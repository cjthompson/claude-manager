package bot

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"sync"

	tgbotapi "github.com/go-telegram-bot-api/telegram-bot-api/v5"
	"nhooyr.io/websocket"
)

type Config struct {
	BotToken       string
	AllowedUserIDs []int64 // restrict to specific users, empty = allow all
	DaemonWSURL    string  // e.g., ws://127.0.0.1:7483/ws
	DaemonWSToken  string  // bearer token for daemon auth
}

type Bot struct {
	config Config
	api    *tgbotapi.BotAPI
	ws     *websocket.Conn
	mu     sync.Mutex
	reqID  int
	agents map[string]*agentInfo // agent_id -> info
}

type agentInfo struct {
	ID     string
	Prompt string
	State  string
	Stats  map[string]any
}

func New(cfg Config) (*Bot, error) {
	api, err := tgbotapi.NewBotAPI(cfg.BotToken)
	if err != nil {
		return nil, fmt.Errorf("telegram api: %w", err)
	}
	slog.Info("telegram bot authorized", "username", api.Self.UserName)
	return &Bot{
		config: cfg,
		api:    api,
		agents: make(map[string]*agentInfo),
	}, nil
}

func (b *Bot) Run(ctx context.Context) error {
	// Connect to daemon WebSocket
	wsURL := b.config.DaemonWSURL
	if b.config.DaemonWSToken != "" {
		if strings.Contains(wsURL, "?") {
			wsURL += "&token=" + b.config.DaemonWSToken
		} else {
			wsURL += "?token=" + b.config.DaemonWSToken
		}
	}

	conn, _, err := websocket.Dial(ctx, wsURL, nil)
	if err != nil {
		return fmt.Errorf("connect to daemon: %w", err)
	}
	b.ws = conn
	defer conn.CloseNow()

	// Set read limit high for large events
	conn.SetReadLimit(1024 * 1024)

	// Request agent list
	b.sendDaemon(map[string]string{"type": "list", "id": b.nextID()})

	// Start event reader
	go b.readDaemonEvents(ctx)

	// Start Telegram update handler
	u := tgbotapi.NewUpdate(0)
	u.Timeout = 60
	updates := b.api.GetUpdatesChan(u)

	for {
		select {
		case <-ctx.Done():
			return nil
		case update, ok := <-updates:
			if !ok {
				return nil
			}
			b.handleUpdate(ctx, update)
		}
	}
}

func (b *Bot) nextID() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	b.reqID++
	return fmt.Sprintf("tg-%d", b.reqID)
}

func (b *Bot) isAllowed(userID int64) bool {
	if len(b.config.AllowedUserIDs) == 0 {
		return true
	}
	for _, id := range b.config.AllowedUserIDs {
		if id == userID {
			return true
		}
	}
	return false
}

func (b *Bot) sendDaemon(msg map[string]string) {
	data, _ := json.Marshal(msg)
	if b.ws != nil {
		b.ws.Write(context.Background(), websocket.MessageText, data)
	}
}

func (b *Bot) sendDaemonJSON(msg any) {
	data, _ := json.Marshal(msg)
	if b.ws != nil {
		b.ws.Write(context.Background(), websocket.MessageText, data)
	}
}

func (b *Bot) readDaemonEvents(ctx context.Context) {
	for {
		_, data, err := b.ws.Read(ctx)
		if err != nil {
			slog.Warn("daemon ws read error", "error", err)
			return
		}
		var msg map[string]any
		if json.Unmarshal(data, &msg) != nil {
			continue
		}
		b.handleDaemonEvent(msg)
	}
}

func (b *Bot) handleDaemonEvent(msg map[string]any) {
	eventType, _ := msg["type"].(string)
	agentID, _ := msg["agent_id"].(string)

	// Update local agent state
	if agentID != "" {
		b.mu.Lock()
		a, ok := b.agents[agentID]
		if !ok {
			a = &agentInfo{ID: agentID}
			b.agents[agentID] = a
		}
		if s, ok := msg["state"].(string); ok {
			a.State = s
		}
		if p, ok := msg["prompt"].(string); ok && p != "" {
			a.Prompt = p
		}
		if stats, ok := msg["stats"].(map[string]any); ok {
			a.Stats = stats
		}
		b.mu.Unlock()
	}

	// Handle list_response
	if eventType == "list_response" {
		if agentsRaw, ok := msg["agents"]; ok {
			var agentsJSON string
			switch v := agentsRaw.(type) {
			case string:
				agentsJSON = v
			default:
				data, _ := json.Marshal(v)
				agentsJSON = string(data)
			}
			var agents []map[string]any
			json.Unmarshal([]byte(agentsJSON), &agents)
			b.mu.Lock()
			for _, a := range agents {
				id, _ := a["id"].(string)
				if id == "" {
					continue
				}
				b.agents[id] = &agentInfo{
					ID:     id,
					Prompt: fmt.Sprint(a["prompt"]),
					State:  fmt.Sprint(a["state"]),
				}
			}
			b.mu.Unlock()
		}
		return
	}

	// Notify on interesting events (broadcast to all allowed users is complex,
	// so for now we only respond to direct commands)
}

func (b *Bot) handleUpdate(_ context.Context, update tgbotapi.Update) {
	// Handle callback queries (inline keyboard buttons)
	if update.CallbackQuery != nil {
		b.handleCallback(update.CallbackQuery)
		return
	}

	if update.Message == nil {
		return
	}
	if !b.isAllowed(update.Message.From.ID) {
		return
	}
	if !update.Message.IsCommand() {
		return
	}

	chatID := update.Message.Chat.ID

	switch update.Message.Command() {
	case "start", "help":
		b.reply(chatID, "clauded Telegram bot\n\n"+
			"/spawn <prompt> — spawn a new agent\n"+
			"/list — list all agents\n"+
			"/input <id> <text> — send input to agent\n"+
			"/kill <id> — kill an agent\n"+
			"/stats — show global stats\n"+
			"/close <id> — close agent stdin")

	case "spawn":
		prompt := update.Message.CommandArguments()
		if prompt == "" {
			b.reply(chatID, "Usage: /spawn <prompt>")
			return
		}
		b.sendDaemonJSON(map[string]any{
			"type":        "spawn",
			"id":          b.nextID(),
			"prompt":      prompt,
			"working_dir": ".",
		})
		b.reply(chatID, "Spawning agent...")

	case "list":
		b.sendDaemon(map[string]string{"type": "list", "id": b.nextID()})
		// Build list from local state
		b.mu.Lock()
		var lines []string
		for _, a := range b.agents {
			line := fmt.Sprintf("• `%s` [%s] %s", a.ID, a.State, truncateStr(a.Prompt, 40))
			if a.Stats != nil {
				if pct, ok := a.Stats["context_used_percent"].(float64); ok && pct > 0 {
					line += fmt.Sprintf(" (%.0f%% ctx)", pct)
				}
				if cost, ok := a.Stats["cost_usd"].(float64); ok && cost > 0 {
					line += fmt.Sprintf(" $%.2f", cost)
				}
			}
			lines = append(lines, line)
		}
		b.mu.Unlock()
		if len(lines) == 0 {
			b.reply(chatID, "No agents running.")
		} else {
			b.replyMarkdown(chatID, strings.Join(lines, "\n"))
		}

	case "input":
		args := update.Message.CommandArguments()
		parts := strings.SplitN(args, " ", 2)
		if len(parts) < 2 {
			b.reply(chatID, "Usage: /input <agent-id> <text>")
			return
		}
		b.sendDaemonJSON(map[string]any{
			"type":     "input",
			"id":       b.nextID(),
			"agent_id": parts[0],
			"text":     parts[1],
		})
		b.reply(chatID, "Input sent.")

	case "kill":
		agentID := strings.TrimSpace(update.Message.CommandArguments())
		if agentID == "" {
			b.reply(chatID, "Usage: /kill <agent-id>")
			return
		}
		b.sendDaemonJSON(map[string]any{
			"type":     "kill",
			"id":       b.nextID(),
			"agent_id": agentID,
		})
		b.reply(chatID, "Kill sent.")

	case "close":
		agentID := strings.TrimSpace(update.Message.CommandArguments())
		if agentID == "" {
			b.reply(chatID, "Usage: /close <agent-id>")
			return
		}
		b.sendDaemonJSON(map[string]any{
			"type":     "close",
			"id":       b.nextID(),
			"agent_id": agentID,
		})
		b.reply(chatID, "Close sent.")

	case "stats":
		b.mu.Lock()
		running, waiting, done, totalCost := 0, 0, 0, 0.0
		for _, a := range b.agents {
			switch a.State {
			case "running":
				running++
			case "waiting_input", "waiting_permission":
				waiting++
			case "done":
				done++
			}
			if a.Stats != nil {
				if cost, ok := a.Stats["cost_usd"].(float64); ok {
					totalCost += cost
				}
			}
		}
		b.mu.Unlock()
		b.reply(chatID, fmt.Sprintf("Agents: %d running, %d waiting, %d done\nTotal cost: $%.2f", running, waiting, done, totalCost))

	default:
		b.reply(chatID, "Unknown command. Try /help")
	}
}

func (b *Bot) handleCallback(cq *tgbotapi.CallbackQuery) {
	if !b.isAllowed(cq.From.ID) {
		return
	}

	data := cq.Data
	// Format: "perm:allow:agent-id" or "perm:deny:agent-id"
	parts := strings.SplitN(data, ":", 3)
	if len(parts) != 3 || parts[0] != "perm" {
		return
	}
	decision := parts[1]
	agentID := parts[2]

	b.sendDaemonJSON(map[string]any{
		"type":     "permission_response",
		"id":       b.nextID(),
		"agent_id": agentID,
		"decision": decision,
	})

	callback := tgbotapi.NewCallback(cq.ID, fmt.Sprintf("Permission %sed", decision))
	b.api.Request(callback)

	// Edit the message to show the decision
	edit := tgbotapi.NewEditMessageText(cq.Message.Chat.ID, cq.Message.MessageID,
		fmt.Sprintf("Permission %sed for %s", decision, agentID))
	b.api.Send(edit)
}

func (b *Bot) reply(chatID int64, text string) {
	msg := tgbotapi.NewMessage(chatID, text)
	b.api.Send(msg)
}

func (b *Bot) replyMarkdown(chatID int64, text string) {
	msg := tgbotapi.NewMessage(chatID, text)
	msg.ParseMode = "Markdown"
	b.api.Send(msg)
}

func truncateStr(s string, max int) string {
	if len(s) <= max {
		return s
	}
	return s[:max] + "..."
}

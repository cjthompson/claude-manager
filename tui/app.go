package tui

import (
	"fmt"
	"strings"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/cjthompson/claude-manager/internal/events"
	"github.com/cjthompson/claude-manager/pkg/client"
	"github.com/cjthompson/claude-manager/tui/views"
)

type view int

const (
	viewList view = iota
	viewDetail
	viewNewPrompt
	viewInput
)

type EventMsg events.Event

type Model struct {
	client      *client.Client
	width       int
	height      int
	view        view
	selected    int
	agents      map[string]*views.AgentDetail
	agentIDs    []string
	promptInput string
}

func NewModel(c *client.Client) Model {
	return Model{client: c, agents: make(map[string]*views.AgentDetail)}
}

func (m Model) Init() tea.Cmd { return waitForEvent(m.client) }

func waitForEvent(c *client.Client) tea.Cmd {
	return func() tea.Msg {
		ev, ok := <-c.Events
		if !ok {
			return tea.Quit()
		}
		return EventMsg(ev)
	}
}

func (m Model) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	switch msg := msg.(type) {
	case tea.WindowSizeMsg:
		m.width = msg.Width
		m.height = msg.Height
		return m, nil
	case tea.KeyMsg:
		return m.handleKey(msg)
	case EventMsg:
		m.handleEvent(events.Event(msg))
		return m, waitForEvent(m.client)
	}
	return m, nil
}

func (m Model) handleKey(msg tea.KeyMsg) (tea.Model, tea.Cmd) {
	key := msg.String()
	if m.view == viewInput {
		switch key {
		case "enter":
			if m.promptInput != "" && m.selected < len(m.agentIDs) {
				_ = m.client.SendInput(m.agentIDs[m.selected], m.promptInput)
				m.promptInput = ""
				m.view = viewDetail
			}
			return m, nil
		case "esc":
			m.promptInput = ""
			m.view = viewDetail
			return m, nil
		case "backspace":
			if len(m.promptInput) > 0 {
				m.promptInput = m.promptInput[:len(m.promptInput)-1]
			}
			return m, nil
		default:
			if len(key) == 1 {
				m.promptInput += key
			}
			return m, nil
		}
	}
	if m.view == viewNewPrompt {
		switch key {
		case "enter":
			if m.promptInput != "" {
				_, _ = m.client.Spawn(m.promptInput, ".")
				m.promptInput = ""
				m.view = viewList
			}
			return m, nil
		case "esc":
			m.promptInput = ""
			m.view = viewList
			return m, nil
		case "backspace":
			if len(m.promptInput) > 0 {
				m.promptInput = m.promptInput[:len(m.promptInput)-1]
			}
			return m, nil
		default:
			if len(key) == 1 {
				m.promptInput += key
			}
			return m, nil
		}
	}
	switch key {
	case "q", "ctrl+c":
		return m, tea.Quit
	case "up", "k":
		if m.view == viewList && m.selected > 0 {
			m.selected--
		}
	case "down", "j":
		if m.view == viewList && m.selected < len(m.agentIDs)-1 {
			m.selected++
		}
	case "enter":
		if m.view == viewList && len(m.agentIDs) > 0 {
			m.view = viewDetail
		}
	case "esc":
		m.view = viewList
	case "n":
		if m.view == viewList {
			m.view = viewNewPrompt
			m.promptInput = ""
		}
	case "a":
		if m.view == viewDetail && m.selected < len(m.agentIDs) {
			if d, ok := m.agents[m.agentIDs[m.selected]]; ok && d.State == "waiting_permission" {
				_ = m.client.RespondPermission(m.agentIDs[m.selected], "allow")
			}
		}
	case "d":
		if m.view == viewDetail && m.selected < len(m.agentIDs) {
			if d, ok := m.agents[m.agentIDs[m.selected]]; ok && d.State == "waiting_permission" {
				_ = m.client.RespondPermission(m.agentIDs[m.selected], "deny")
			}
		}
	case "i":
		if m.view == viewDetail && m.selected < len(m.agentIDs) {
			if d, ok := m.agents[m.agentIDs[m.selected]]; ok && d.State == "waiting_input" {
				m.view = viewInput
				m.promptInput = ""
			}
		}
	case "K":
		if m.view == viewList && len(m.agentIDs) > 0 && m.selected < len(m.agentIDs) {
			_ = m.client.Kill(m.agentIDs[m.selected])
		}
	}
	return m, nil
}

func (m *Model) handleEvent(ev events.Event) {
	id := ev.AgentID
	if id == "" {
		return
	}
	d, exists := m.agents[id]
	if !exists {
		d = &views.AgentDetail{ID: id}
		m.agents[id] = d
		m.agentIDs = append(m.agentIDs, id)
	}
	switch ev.Type {
	case events.DaemonEventAgentSpawned:
		d.Prompt = ev.Prompt
		d.State = "running"
	case events.DaemonEventTextDelta:
		lines := strings.Split(ev.Text, "\n")
		d.Lines = append(d.Lines, lines...)
		if len(d.Lines) > 200 {
			d.Lines = d.Lines[len(d.Lines)-200:]
		}
	case events.DaemonEventToolUse:
		d.Lines = append(d.Lines, StyleDim.Render(fmt.Sprintf("[tool] %s: %s", ev.Tool, ev.ToolInput)))
	case events.DaemonEventToolResult:
		if ev.ToolOutput != "" {
			d.Lines = append(d.Lines, StyleDim.Render(fmt.Sprintf("[result] %s", ev.ToolOutput)))
		}
	case events.DaemonEventAgentDone:
		d.State = "done"
		if ev.Stats != nil {
			d.Stats = *ev.Stats
		}
	case events.DaemonEventAgentError:
		d.State = "error"
		if ev.Stats != nil {
			d.Stats = *ev.Stats
		}
		d.Lines = append(d.Lines, StyleError.Render(fmt.Sprintf("[error] %s", ev.Error)))
	case events.DaemonEventAgentStateChanged:
		d.State = ev.State
		if ev.Stats != nil {
			d.Stats = *ev.Stats
		}
	case events.DaemonEventPermissionPrompt:
		d.State = "waiting_permission"
		if ev.PermissionReq != nil {
			d.PendingTool = ev.Tool
			d.PendingToolInput = ev.ToolInput
		}
	case events.DaemonEventPermissionResolved:
		d.State = ev.State
		d.PendingTool = ""
		d.PendingToolInput = ""
	}
}

func (m Model) View() string {
	switch m.view {
	case viewNewPrompt:
		return fmt.Sprintf("%s\n\nPrompt: %s_\n\n%s", StyleTitle.Render("New Agent"), m.promptInput, StyleHelp.Render("enter: spawn  esc: cancel"))
	case viewInput:
		if m.selected < len(m.agentIDs) {
			if d, ok := m.agents[m.agentIDs[m.selected]]; ok {
				detail := views.RenderAgentDetail(*d, m.width, m.height-3)
				return detail + "\n" + StyleTitle.Render("Input: ") + m.promptInput + "_\n" + StyleHelp.Render("enter: send  esc: cancel")
			}
		}
		return "No agent selected"
	case viewDetail:
		if m.selected < len(m.agentIDs) {
			if d, ok := m.agents[m.agentIDs[m.selected]]; ok {
				return views.RenderAgentDetail(*d, m.width, m.height)
			}
		}
		return "No agent selected"
	default:
		items := make([]views.AgentListItem, len(m.agentIDs))
		for i, id := range m.agentIDs {
			d := m.agents[id]
			output := ""
			if len(d.Lines) > 0 {
				output = d.Lines[len(d.Lines)-1]
			}
			items[i] = views.AgentListItem{ID: d.ID, Prompt: d.Prompt, State: d.State, Output: output, Stats: d.Stats}
		}
		return views.RenderAgentList(items, m.selected, m.width, m.height)
	}
}

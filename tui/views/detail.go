package views

import (
	"fmt"
	"strings"

	"github.com/cjthompson/claude-manager/internal/events"
	"github.com/cjthompson/claude-manager/tui/style"
)

type AgentDetail struct {
	ID               string
	Prompt           string
	State            string
	Lines            []string
	Stats            events.AgentStats
	PendingTool      string
	PendingToolInput string
}

func RenderAgentDetail(d AgentDetail, width, height int) string {
	var b strings.Builder
	header := fmt.Sprintf("%s  %s", d.ID, style.Dim.Render(Truncate(d.Prompt, 60)))
	b.WriteString(style.Title.Render(header))
	b.WriteString("\n")
	var stateStyle func(strs ...string) string
	switch d.State {
	case "running":
		stateStyle = style.Running.Render
	case "done":
		stateStyle = style.Done.Render
	case "error":
		stateStyle = style.Error.Render
	case "waiting_permission":
		stateStyle = style.WaitingPermission.Render
	default:
		stateStyle = style.Dim.Render
	}
	b.WriteString(stateStyle(d.State))
	b.WriteString("\n\n")
	maxLines := height - 5
	if maxLines < 1 {
		maxLines = 1
	}
	start := 0
	if len(d.Lines) > maxLines {
		start = len(d.Lines) - maxLines
	}
	for _, line := range d.Lines[start:] {
		b.WriteString(line)
		b.WriteString("\n")
	}
	if d.Stats.ContextWindow > 0 || d.Stats.CostUSD > 0 || d.Stats.Turns > 0 {
		b.WriteString(style.Dim.Render("── stats " + strings.Repeat("─", max(0, width-10))))
		b.WriteString("\n")
		var parts []string
		if d.Stats.ContextWindow > 0 {
			used := float64(d.Stats.ContextUsedTokens) / 1000
			total := float64(d.Stats.ContextWindow) / 1000
			unit := "k"
			if total >= 1000 {
				used /= 1000
				total /= 1000
				unit = "M"
			}
			parts = append(parts, fmt.Sprintf("context: %.0f%% (%.0f%s/%.0f%s)", d.Stats.ContextUsedPercent, used, unit, total, unit))
		}
		if d.Stats.TokensIn > 0 {
			parts = append(parts, fmt.Sprintf("tokens: %d in / %d out", d.Stats.TokensIn, d.Stats.TokensOut))
		}
		if d.Stats.CostUSD > 0 {
			parts = append(parts, fmt.Sprintf("cost: $%.2f", d.Stats.CostUSD))
		}
		if d.Stats.ToolCalls > 0 {
			parts = append(parts, fmt.Sprintf("tools: %d", d.Stats.ToolCalls))
		}
		if d.Stats.Turns > 0 {
			parts = append(parts, fmt.Sprintf("turns: %d", d.Stats.Turns))
		}
		if d.Stats.DurationSeconds > 0 {
			parts = append(parts, fmt.Sprintf("duration: %.1fs", d.Stats.DurationSeconds))
		}
		b.WriteString(style.Dim.Render(strings.Join(parts, "  ")))
		b.WriteString("\n")
	}
	if d.State == "waiting_permission" && d.PendingTool != "" {
		b.WriteString("\n")
		b.WriteString(style.WaitingPermission.Render("  Permission needed:"))
		b.WriteString("\n")
		b.WriteString(fmt.Sprintf("    %s: %s\n", d.PendingTool, d.PendingToolInput))
		b.WriteString("\n")
	}
	help := "esc: back  q: quit"
	if d.State == "waiting_permission" {
		help = "a: accept  d: deny  esc: back  q: quit"
	} else if d.State == "waiting_input" {
		help = "i: input  esc: back  q: quit"
	}
	b.WriteString(style.Help.Render(help))
	return b.String()
}

package views

import (
	"fmt"
	"strings"

	"github.com/cjthompson/claude-manager/internal/buildinfo"
	"github.com/cjthompson/claude-manager/tui/style"
)

type AgentListItem struct {
	ID     string
	Prompt string
	State  string
	Output string
}

func RenderAgentList(agents []AgentListItem, selected int, width, height int) string {
	var b strings.Builder
	b.WriteString(style.Title.Render("clauded agents"))
	b.WriteString("\n\n")
	if len(agents) == 0 {
		b.WriteString(style.Dim.Render("  No agents running. Press 'n' to spawn one."))
		b.WriteString("\n")
	}
	for i, a := range agents {
		var stateStyle func(strs ...string) string
		switch a.State {
		case "running":
			stateStyle = style.Running.Render
		case "done":
			stateStyle = style.Done.Render
		case "error":
			stateStyle = style.Error.Render
		default:
			stateStyle = style.Dim.Render
		}
		cursor := "  "
		if i == selected {
			cursor = "> "
		}
		line := fmt.Sprintf("%s%s [%s] %s", cursor, a.ID, stateStyle(a.State), Truncate(a.Prompt, 60))
		if i == selected {
			line = style.Selected.Render(line)
		}
		b.WriteString(line)
		b.WriteString("\n")
		if a.Output != "" {
			b.WriteString(style.Dim.Render(fmt.Sprintf("    %s", Truncate(a.Output, width-6))))
			b.WriteString("\n")
		}
	}
	b.WriteString("\n")
	b.WriteString(style.Help.Render("n: new  enter: view  K: kill  q: quit"))
	b.WriteString("\n")
	b.WriteString(style.Dim.Render(buildinfo.Version()))
	return b.String()
}

func Truncate(s string, max int) string {
	if max <= 3 {
		return s
	}
	if len(s) <= max {
		return s
	}
	return s[:max-3] + "..."
}

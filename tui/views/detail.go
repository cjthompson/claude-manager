package views

import (
	"fmt"
	"strings"

	"github.com/cjthompson/claude-manager/tui/style"
)

type AgentDetail struct {
	ID     string
	Prompt string
	State  string
	Lines  []string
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
	b.WriteString("\n")
	b.WriteString(style.Help.Render("esc: back  q: quit"))
	return b.String()
}

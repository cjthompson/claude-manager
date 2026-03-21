package main

import (
	"fmt"
	"os"
	"path/filepath"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/cjthompson/claude-manager/pkg/client"
	"github.com/cjthompson/claude-manager/tui"
)

func main() {
	home, _ := os.UserHomeDir()
	sockPath := filepath.Join(home, ".claude-manager", "clauded.sock")
	c, err := client.Dial(sockPath)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Cannot connect to clauded: %v\nIs the daemon running?\n", err)
		os.Exit(1)
	}
	defer c.Close()
	p := tea.NewProgram(tui.NewModel(c), tea.WithAltScreen())
	if _, err := p.Run(); err != nil {
		fmt.Fprintf(os.Stderr, "TUI error: %v\n", err)
		os.Exit(1)
	}
}

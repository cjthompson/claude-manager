package style

import "github.com/charmbracelet/lipgloss"

var (
	Title    = lipgloss.NewStyle().Bold(true).Foreground(lipgloss.Color("39"))
	Running  = lipgloss.NewStyle().Foreground(lipgloss.Color("42"))
	Done     = lipgloss.NewStyle().Foreground(lipgloss.Color("245"))
	Error    = lipgloss.NewStyle().Foreground(lipgloss.Color("196"))
	Selected = lipgloss.NewStyle().Bold(true).Background(lipgloss.Color("236"))
	Prompt   = lipgloss.NewStyle().Foreground(lipgloss.Color("252"))
	Dim      = lipgloss.NewStyle().Foreground(lipgloss.Color("245"))
	Help         = lipgloss.NewStyle().Foreground(lipgloss.Color("241"))
	WaitingInput      = lipgloss.NewStyle().Foreground(lipgloss.Color("214"))
	WaitingPermission = lipgloss.NewStyle().Bold(true).Foreground(lipgloss.Color("196"))
	CtxLow            = lipgloss.NewStyle().Foreground(lipgloss.Color("42"))
	CtxMed       = lipgloss.NewStyle().Foreground(lipgloss.Color("214"))
	CtxHigh      = lipgloss.NewStyle().Foreground(lipgloss.Color("196"))
)

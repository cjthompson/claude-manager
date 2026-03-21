package rules

import (
	"fmt"
	"path/filepath"
)

type Action string

const (
	ActionAccept Action = "accept"
	ActionDeny   Action = "deny"
	ActionPrompt Action = "prompt"
)

type Rule struct {
	Action  Action   `json:"action"`
	Tools   []string `json:"tools"`
	Pattern string   `json:"pattern,omitempty"`
}

type Engine struct {
	rules []Rule
}

func NewEngine(rules []Rule) *Engine {
	return &Engine{rules: rules}
}

// Evaluate returns the action for a given tool and input.
// Rules are evaluated in order; first match wins. Default: prompt.
func (e *Engine) Evaluate(toolName string, toolInput map[string]any) Action {
	for _, r := range e.rules {
		if !toolMatches(r.Tools, toolName) {
			continue
		}
		if r.Pattern == "" {
			return r.Action
		}
		if patternMatches(r.Pattern, toolName, toolInput) {
			return r.Action
		}
	}
	return ActionPrompt
}

func toolMatches(tools []string, name string) bool {
	for _, t := range tools {
		if t == name {
			return true
		}
	}
	return false
}

func patternMatches(pattern, toolName string, input map[string]any) bool {
	var value string
	switch toolName {
	case "Bash":
		if cmd, ok := input["command"]; ok {
			value = fmt.Sprint(cmd)
		}
	case "Write", "Edit", "Read":
		if fp, ok := input["file_path"]; ok {
			value = fmt.Sprint(fp)
		}
	default:
		return false
	}
	matched, _ := filepath.Match(pattern, value)
	return matched
}

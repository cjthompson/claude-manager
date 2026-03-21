package rules

import (
	"testing"
)

func TestEvaluateAcceptByToolName(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionAccept, Tools: []string{"Read", "Glob", "Grep"}},
	})
	if got := e.Evaluate("Read", nil); got != ActionAccept {
		t.Errorf("expected accept, got %s", got)
	}
}

func TestEvaluateDenyByPattern(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionDeny, Tools: []string{"Bash"}, Pattern: "rm -rf /*"},
	})
	got := e.Evaluate("Bash", map[string]any{"command": "rm -rf /home"})
	if got != ActionDeny {
		t.Errorf("expected deny, got %s", got)
	}
}

func TestEvaluateAcceptByPattern(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git *"},
		{Action: ActionPrompt, Tools: []string{"Bash"}},
	})
	got := e.Evaluate("Bash", map[string]any{"command": "git status"})
	if got != ActionAccept {
		t.Errorf("expected accept, got %s", got)
	}
}

func TestEvaluateFirstMatchWins(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionAccept, Tools: []string{"Bash"}, Pattern: "git *"},
		{Action: ActionDeny, Tools: []string{"Bash"}},
	})
	got := e.Evaluate("Bash", map[string]any{"command": "git push"})
	if got != ActionAccept {
		t.Errorf("expected accept for git push, got %s", got)
	}
	got = e.Evaluate("Bash", map[string]any{"command": "echo hello"})
	if got != ActionDeny {
		t.Errorf("expected deny for echo, got %s", got)
	}
}

func TestEvaluateDefaultPrompt(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionAccept, Tools: []string{"Read"}},
	})
	got := e.Evaluate("Bash", map[string]any{"command": "ls"})
	if got != ActionPrompt {
		t.Errorf("expected prompt, got %s", got)
	}
}

func TestEvaluateWritePatternMatchesFilePath(t *testing.T) {
	e := NewEngine([]Rule{
		{Action: ActionDeny, Tools: []string{"Write"}, Pattern: "/etc/*"},
		{Action: ActionAccept, Tools: []string{"Write"}},
	})
	got := e.Evaluate("Write", map[string]any{"file_path": "/etc/passwd"})
	if got != ActionDeny {
		t.Errorf("expected deny for /etc/passwd, got %s", got)
	}
	got = e.Evaluate("Write", map[string]any{"file_path": "/tmp/test.txt"})
	if got != ActionAccept {
		t.Errorf("expected accept for /tmp/test.txt, got %s", got)
	}
}

func TestLoadRulesMissing(t *testing.T) {
	rules, err := LoadRules("/nonexistent/path/rules.json")
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(rules) != len(DefaultRules) {
		t.Errorf("expected default rules, got %d rules", len(rules))
	}
}

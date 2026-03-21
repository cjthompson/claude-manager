package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"path/filepath"
	"time"
)

type hookInput struct {
	SessionID string         `json:"session_id"`
	CWD       string         `json:"cwd"`
	ToolName  string         `json:"tool_name"`
	ToolInput map[string]any `json:"tool_input"`
}

type command struct {
	Type      string         `json:"type"`
	ID        string         `json:"id"`
	SessionID string         `json:"session_id,omitempty"`
	ToolName  string         `json:"tool_name,omitempty"`
	ToolInput map[string]any `json:"tool_input,omitempty"`
	WorkDir   string         `json:"working_dir,omitempty"`
}

type response struct {
	Type     string `json:"type"`
	ID       string `json:"id"`
	Decision string `json:"decision,omitempty"`
	Error    string `json:"error,omitempty"`
}

type hookOutput struct {
	HookSpecificOutput hookSpecific `json:"hookSpecificOutput"`
}

type hookSpecific struct {
	HookEventName string       `json:"hookEventName"`
	Decision      hookDecision `json:"decision"`
}

type hookDecision struct {
	Behavior string `json:"behavior"`
}

func main() {
	// Read permission request from stdin
	data, err := io.ReadAll(os.Stdin)
	if err != nil {
		fmt.Fprintf(os.Stderr, "clauded-hook: read stdin: %v\n", err)
		os.Exit(1)
	}

	var input hookInput
	if err := json.Unmarshal(data, &input); err != nil {
		fmt.Fprintf(os.Stderr, "clauded-hook: parse input: %v\n", err)
		os.Exit(1)
	}

	// Connect to daemon
	home, _ := os.UserHomeDir()
	sockPath := filepath.Join(home, ".claude-manager", "clauded.sock")
	conn, err := net.DialTimeout("unix", sockPath, 5*time.Second)
	if err != nil {
		// Daemon not running — exit without output (defer to Claude Code default)
		os.Exit(0)
	}
	defer conn.Close()

	// Set deadline for the entire operation (just under Claude Code's 300s timeout)
	conn.SetDeadline(time.Now().Add(290 * time.Second))

	// Send permission request command
	cmd := command{
		Type:      "permission_request",
		ID:        "hook-1",
		SessionID: input.SessionID,
		ToolName:  input.ToolName,
		ToolInput: input.ToolInput,
		WorkDir:   input.CWD,
	}
	cmdData, _ := json.Marshal(cmd)
	cmdData = append(cmdData, '\n')
	if _, err := conn.Write(cmdData); err != nil {
		os.Exit(0)
	}

	// Read responses line by line until we get ours
	scanner := bufio.NewScanner(conn)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		var resp response
		if err := json.Unmarshal(scanner.Bytes(), &resp); err != nil {
			continue
		}
		if resp.ID != "hook-1" {
			continue // skip broadcast events
		}
		if resp.Decision == "" || resp.Error != "" {
			// Error or no decision — exit without output
			os.Exit(0)
		}
		// Write hook output
		out := hookOutput{
			HookSpecificOutput: hookSpecific{
				HookEventName: "PermissionRequest",
				Decision:      hookDecision{Behavior: resp.Decision},
			},
		}
		json.NewEncoder(os.Stdout).Encode(out)
		os.Exit(0)
	}

	// Connection closed without a response
	os.Exit(0)
}

package daemon

import (
	"os"
	"path/filepath"
)

type Config struct {
	SocketPath          string
	PIDFile             string
	ShutdownDrainSec    int
	ClaudeExecutable    string
	MaxConcurrentAgents int
	OutputBufferLines   int
	WSEnabled           bool
	WSListen            string
	WSAuthMode          string
	WSAuthToken         string
}

func DefaultConfig() Config {
	home, _ := os.UserHomeDir()
	dir := filepath.Join(home, ".claude-manager")
	return Config{
		SocketPath:          filepath.Join(dir, "clauded.sock"),
		PIDFile:             filepath.Join(dir, "clauded.pid"),
		ShutdownDrainSec:    10,
		ClaudeExecutable:    "claude",
		MaxConcurrentAgents: 5,
		OutputBufferLines:   200,
		WSEnabled:           false,
		WSListen:            "127.0.0.1:7483",
		WSAuthMode:          "bearer",
	}
}

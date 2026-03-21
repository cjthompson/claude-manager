package daemon_test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"github.com/cjthompson/claude-manager/internal/daemon"
)

func TestDaemonStartAndStop(t *testing.T) {
	t.Parallel()
	tmpDir := t.TempDir()
	cfg := daemon.Config{
		SocketPath: filepath.Join(tmpDir, "test.sock"), PIDFile: filepath.Join(tmpDir, "test.pid"),
		ShutdownDrainSec: 1, ClaudeExecutable: "echo", MaxConcurrentAgents: 5, OutputBufferLines: 50,
	}
	ctx, cancel := context.WithCancel(context.Background())
	errCh := make(chan error, 1)
	go func() { errCh <- daemon.New(cfg).Run(ctx) }()
	time.Sleep(200 * time.Millisecond)
	cancel()
	select {
	case err := <-errCh:
		if err != nil {
			t.Fatalf("daemon error: %v", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("daemon did not shut down")
	}
}

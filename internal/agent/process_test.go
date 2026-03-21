package agent_test

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/events"
)

func TestProcessSpawnAndReadOutput(t *testing.T) {
	t.Parallel()
	p, err := agent.NewProcess(agent.ProcessConfig{
		Command: "echo",
		Args:    []string{`{"type":"result","result":"Done."}`},
		WorkDir: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("NewProcess: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	eventCh := make(chan events.RawStreamEvent, 10)
	errCh := make(chan error, 1)
	go func() { errCh <- p.Run(ctx, eventCh); close(eventCh) }()
	var collected []events.RawStreamEvent
	for ev := range eventCh {
		collected = append(collected, ev)
	}
	if err := <-errCh; err != nil {
		t.Fatalf("Run error: %v", err)
	}
	if len(collected) != 1 {
		t.Fatalf("expected 1 event, got %d", len(collected))
	}
	if collected[0].Result != "Done." {
		t.Errorf("expected 'Done.', got %q", collected[0].Result)
	}
}

func TestProcessMultiLineOutput(t *testing.T) {
	t.Parallel()
	p, err := agent.NewProcess(agent.ProcessConfig{
		Command: "printf",
		Args:    []string{`{"type":"system","subtype":"init","session_id":"s1"}\n{"type":"result","result":"ok"}\n`},
		WorkDir: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("NewProcess: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	eventCh := make(chan events.RawStreamEvent, 10)
	errCh := make(chan error, 1)
	go func() { errCh <- p.Run(ctx, eventCh); close(eventCh) }()
	var collected []events.RawStreamEvent
	for ev := range eventCh {
		collected = append(collected, ev)
	}
	<-errCh
	if len(collected) != 2 {
		t.Fatalf("expected 2 events, got %d", len(collected))
	}
	if collected[0].SessionID != "s1" {
		t.Errorf("expected session_id s1, got %q", collected[0].SessionID)
	}
}

func TestProcessContextCancellation(t *testing.T) {
	t.Parallel()
	p, err := agent.NewProcess(agent.ProcessConfig{
		Command: "sleep",
		Args:    []string{"60"},
		WorkDir: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("NewProcess: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	eventCh := make(chan events.RawStreamEvent, 10)
	errCh := make(chan error, 1)
	go func() { errCh <- p.Run(ctx, eventCh); close(eventCh) }()
	cancel()
	select {
	case <-errCh:
	case <-time.After(5 * time.Second):
		t.Fatal("process did not exit after context cancellation")
	}
}

func TestProcessStderrCapture(t *testing.T) {
	t.Parallel()
	p, err := agent.NewProcess(agent.ProcessConfig{
		Command: "sh",
		Args:    []string{"-c", `echo '{"type":"result","result":"ok"}' && echo "warning: something" >&2`},
		WorkDir: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("NewProcess: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	eventCh := make(chan events.RawStreamEvent, 10)
	errCh := make(chan error, 1)
	go func() { errCh <- p.Run(ctx, eventCh); close(eventCh) }()
	for range eventCh {
	}
	<-errCh
	stderr := p.Stderr()
	if !strings.Contains(stderr, "warning: something") {
		t.Errorf("expected stderr to contain warning, got %q", stderr)
	}
}

func TestProcessWriteStdin(t *testing.T) {
	t.Parallel()
	p, err := agent.NewProcess(agent.ProcessConfig{
		Command: "cat",
		WorkDir: t.TempDir(),
	})
	if err != nil {
		t.Fatalf("NewProcess: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	eventCh := make(chan events.RawStreamEvent, 10)
	errCh := make(chan error, 1)
	go func() { errCh <- p.Run(ctx, eventCh); close(eventCh) }()
	err = p.WriteStdin([]byte(`{"type":"result","result":"echoed"}` + "\n"))
	if err != nil {
		t.Fatalf("WriteStdin: %v", err)
	}
	p.CloseStdin()
	var collected []events.RawStreamEvent
	for ev := range eventCh {
		collected = append(collected, ev)
	}
	<-errCh
	if len(collected) != 1 {
		t.Fatalf("expected 1 event, got %d", len(collected))
	}
	if collected[0].Result != "echoed" {
		t.Errorf("expected 'echoed', got %q", collected[0].Result)
	}
}

func TestProcessSendMessage(t *testing.T) {
	proc, err := agent.NewProcess(agent.ProcessConfig{Command: "cat"})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	eventCh := make(chan events.RawStreamEvent, 10)
	errCh := make(chan error, 1)
	go func() { errCh <- proc.Run(ctx, eventCh); close(eventCh) }()
	if err := proc.SendMessage("sess-123", "hello world"); err != nil {
		t.Fatalf("SendMessage: %v", err)
	}
	proc.CloseStdin()
	<-errCh
}

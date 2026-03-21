package agent

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os/exec"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/cjthompson/claude-manager/internal/events"
)

// ProcessConfig holds configuration for spawning a subprocess.
type ProcessConfig struct {
	Command string
	Args    []string
	WorkDir string
}

// Process wraps an exec.Cmd with stdin/stdout/stderr pipe management.
type Process struct {
	config    ProcessConfig
	cmd       *exec.Cmd
	stdin     io.WriteCloser
	mu        sync.Mutex
	stderrBuf stderrRingBuffer
	ready     chan struct{} // closed when stdin pipe is available
}

// NewProcess creates a new Process from the given config. The process is not
// started until Run is called.
func NewProcess(cfg ProcessConfig) (*Process, error) {
	if cfg.Command == "" {
		return nil, fmt.Errorf("command is required")
	}
	return &Process{config: cfg, ready: make(chan struct{})}, nil
}

// Run starts the subprocess, streams NDJSON events from stdout to eventCh,
// captures stderr, and returns when the process exits.
// Context cancellation kills the subprocess.
// The caller is responsible for closing eventCh after Run returns.
func (p *Process) Run(ctx context.Context, eventCh chan<- events.RawStreamEvent) error {
	p.cmd = exec.CommandContext(ctx, p.config.Command, p.config.Args...)
	p.cmd.Dir = p.config.WorkDir

	stdout, err := p.cmd.StdoutPipe()
	if err != nil {
		return fmt.Errorf("stdout pipe: %w", err)
	}

	p.mu.Lock()
	p.stdin, err = p.cmd.StdinPipe()
	p.mu.Unlock()
	if err != nil {
		return fmt.Errorf("stdin pipe: %w", err)
	}

	stderr, err := p.cmd.StderrPipe()
	if err != nil {
		return fmt.Errorf("stderr pipe: %w", err)
	}

	p.cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	p.cmd.Cancel = func() error {
		return syscall.Kill(-p.cmd.Process.Pid, syscall.SIGTERM)
	}
	p.cmd.WaitDelay = 5 * time.Second

	if err := p.cmd.Start(); err != nil {
		return fmt.Errorf("start: %w", err)
	}

	// Signal that stdin is ready for use.
	close(p.ready)

	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		p.drainStderr(stderr)
	}()

	parseErr := events.Parse(stdout, eventCh)
	if parseErr != nil {
		slog.Warn("parser error", "error", parseErr)
	}

	wg.Wait()
	waitErr := p.cmd.Wait()
	if ctx.Err() != nil {
		return nil
	}
	return waitErr
}

// WriteStdin writes data to the subprocess's stdin. It blocks until the
// process has started and the stdin pipe is available.
func (p *Process) WriteStdin(data []byte) error {
	<-p.ready
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.stdin == nil {
		return fmt.Errorf("stdin not available")
	}
	_, err := p.stdin.Write(data)
	return err
}

// CloseStdin closes the subprocess's stdin pipe, signaling EOF to the process.
func (p *Process) CloseStdin() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.stdin != nil {
		p.stdin.Close()
	}
}

// stream-json message types for sending input to a running Claude session.
type streamJSONMessage struct {
	Type            string        `json:"type"`
	SessionID       string        `json:"session_id"`
	Message         streamUserMsg `json:"message"`
	ParentToolUseID *string       `json:"parent_tool_use_id"`
}

type streamUserMsg struct {
	Role    string `json:"role"`
	Content string `json:"content"`
}

// SendMessage sends a user message to the running subprocess via stdin,
// formatted as stream-json.
func (p *Process) SendMessage(sessionID, text string) error {
	msg := streamJSONMessage{
		Type:      "user",
		SessionID: sessionID,
		Message:   streamUserMsg{Role: "user", Content: text},
	}
	data, err := json.Marshal(msg)
	if err != nil {
		return fmt.Errorf("marshal message: %w", err)
	}
	data = append(data, '\n')
	return p.WriteStdin(data)
}

// SignalGroup sends a signal to the entire process group.
func (p *Process) SignalGroup(sig syscall.Signal) error {
	if p.cmd == nil || p.cmd.Process == nil {
		return nil
	}
	return syscall.Kill(-p.cmd.Process.Pid, sig)
}

// Stderr returns all captured stderr output as a single string.
func (p *Process) Stderr() string { return p.stderrBuf.String() }

func (p *Process) drainStderr(r io.Reader) {
	scanner := bufio.NewScanner(r)
	for scanner.Scan() {
		p.stderrBuf.Add(scanner.Text())
	}
}

// stderrRingBuffer is a bounded buffer that retains the last max lines of stderr.
type stderrRingBuffer struct {
	mu    sync.Mutex
	lines []string
	max   int
}

func (b *stderrRingBuffer) Add(line string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.max == 0 {
		b.max = 100
	}
	b.lines = append(b.lines, line)
	if len(b.lines) > b.max {
		b.lines = b.lines[len(b.lines)-b.max:]
	}
}

func (b *stderrRingBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return strings.Join(b.lines, "\n")
}

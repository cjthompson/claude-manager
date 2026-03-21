package transport_test

import (
	"bufio"
	"context"
	"encoding/json"
	"net"
	"path/filepath"
	"testing"
	"time"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/events"
	"github.com/cjthompson/claude-manager/internal/rules"
	"github.com/cjthompson/claude-manager/internal/transport"
)

func TestUnixListenAndConnect(t *testing.T) {
	t.Parallel()
	sockPath := filepath.Join(t.TempDir(), "test.sock")
	bus := events.NewBus()
	sessions := agent.NewSessionStore(filepath.Join(t.TempDir(), "sessions.json"))
	mgr := agent.NewManager(bus, sessions, rules.NewEngine(rules.DefaultRules))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	srv, err := transport.NewUnixServer(sockPath, bus, mgr)
	if err != nil {
		t.Fatalf("NewUnixServer: %v", err)
	}
	go srv.Serve(ctx)
	time.Sleep(100 * time.Millisecond)
	conn, err := net.Dial("unix", sockPath)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()
	cmd := transport.Command{Type: transport.CmdPing, ID: "p1"}
	data, _ := json.Marshal(cmd)
	data = append(data, '\n')
	_, err = conn.Write(data)
	if err != nil {
		t.Fatalf("write: %v", err)
	}
	conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	scanner := bufio.NewScanner(conn)
	if !scanner.Scan() {
		t.Fatal("no response received")
	}
	var resp transport.Response
	if err := json.Unmarshal(scanner.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if resp.Type != transport.RespPong {
		t.Errorf("expected pong, got %s", resp.Type)
	}
	if resp.ID != "p1" {
		t.Errorf("expected ID p1, got %s", resp.ID)
	}
}

func TestUnixListCommand(t *testing.T) {
	t.Parallel()
	sockPath := filepath.Join(t.TempDir(), "test.sock")
	bus := events.NewBus()
	sessions := agent.NewSessionStore(filepath.Join(t.TempDir(), "sessions.json"))
	mgr := agent.NewManager(bus, sessions, rules.NewEngine(rules.DefaultRules))
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	srv, err := transport.NewUnixServer(sockPath, bus, mgr)
	if err != nil {
		t.Fatalf("NewUnixServer: %v", err)
	}
	go srv.Serve(ctx)
	time.Sleep(100 * time.Millisecond)
	conn, err := net.Dial("unix", sockPath)
	if err != nil {
		t.Fatalf("dial: %v", err)
	}
	defer conn.Close()
	cmd := transport.Command{Type: transport.CmdList, ID: "l1"}
	data, _ := json.Marshal(cmd)
	data = append(data, '\n')
	conn.Write(data)
	conn.SetReadDeadline(time.Now().Add(2 * time.Second))
	scanner := bufio.NewScanner(conn)
	if !scanner.Scan() {
		t.Fatal("no response")
	}
	var resp json.RawMessage
	json.Unmarshal(scanner.Bytes(), &resp)
	if len(resp) == 0 {
		t.Error("expected non-empty response")
	}
}

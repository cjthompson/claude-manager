package daemon

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"path/filepath"
	"strconv"
	"syscall"
	"time"

	"github.com/cjthompson/claude-manager/internal/agent"
	"github.com/cjthompson/claude-manager/internal/events"
	"github.com/cjthompson/claude-manager/internal/rules"
	"github.com/cjthompson/claude-manager/internal/transport"
	"github.com/cjthompson/claude-manager/web"
)

type Daemon struct {
	config Config
	bus    *events.Bus
	mgr    *agent.Manager
	server *transport.UnixServer
}

func New(cfg Config) *Daemon {
	bus := events.NewBus()
	dir := filepath.Dir(cfg.SocketPath)
	sessPath := filepath.Join(dir, "sessions.json")
	sessions := agent.NewSessionStore(sessPath)
	_ = sessions.Load()
	rulesPath := filepath.Join(dir, "rules.json")
	rulesList, err := rules.LoadRules(rulesPath)
	if err != nil {
		slog.Warn("failed to load rules, using defaults", "error", err)
		rulesList = rules.DefaultRules
	}
	engine := rules.NewEngine(rulesList)
	return &Daemon{config: cfg, bus: bus, mgr: agent.NewManagerWithConfigDir(bus, sessions, engine, dir)}
}

func (d *Daemon) Run(ctx context.Context) error {
	dir := filepath.Dir(d.config.SocketPath)
	if err := os.MkdirAll(dir, 0700); err != nil {
		return fmt.Errorf("create state dir: %w", err)
	}
	if err := d.writePIDFile(); err != nil {
		return fmt.Errorf("pid file: %w", err)
	}
	defer d.removePIDFile()
	srv, err := transport.NewUnixServer(d.config.SocketPath, d.bus, d.mgr)
	if err != nil {
		return fmt.Errorf("unix server: %w", err)
	}
	d.server = srv
	defer srv.Close()
	slog.Info("daemon started", "socket", d.config.SocketPath, "pid", os.Getpid())
	if d.config.WSEnabled {
		ws, err := transport.NewWebSocketServer(d.config.WSListen, d.config.WSAuthMode, d.config.WSAuthToken, d.bus, d.mgr, web.FS)
		if err != nil {
			return fmt.Errorf("websocket server: %w", err)
		}
		go ws.Serve(ctx)
		defer ws.Close()
		slog.Info("websocket server started", "listen", d.config.WSListen, "auth", d.config.WSAuthMode)
	}
	ctx, cancel := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer cancel()
	srv.Serve(ctx)
	slog.Info("daemon shutting down")
	d.bus.Publish(events.Event{Type: events.DaemonEventDaemonShuttingDown, Reason: "signal"})
	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer shutdownCancel()
	d.mgr.Shutdown(shutdownCtx)
	return nil
}

func (d *Daemon) writePIDFile() error {
	return os.WriteFile(d.config.PIDFile, []byte(strconv.Itoa(os.Getpid())), 0600)
}

func (d *Daemon) removePIDFile() { os.Remove(d.config.PIDFile) }

// Manager returns the agent manager so tests can spawn agents directly
// with custom commands, bypassing the transport layer.
func (d *Daemon) Manager() *agent.Manager { return d.mgr }

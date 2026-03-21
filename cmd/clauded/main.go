package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"

	"github.com/cjthompson/claude-manager/internal/buildinfo"
	"github.com/cjthompson/claude-manager/internal/daemon"
)

func main() {
	debug := flag.Bool("debug", false, "enable debug logging")
	wsAddr := flag.String("ws", "", "enable WebSocket server on addr:port (e.g., 127.0.0.1:7483)")
	wsToken := flag.String("ws-token", "", "bearer token for WebSocket auth")
	flag.Parse()
	level := slog.LevelInfo
	if *debug {
		level = slog.LevelDebug
	}
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: level})))
	cfg := daemon.DefaultConfig()
	if *wsAddr != "" {
		cfg.WSEnabled = true
		cfg.WSListen = *wsAddr
		cfg.WSAuthToken = *wsToken
		if *wsToken == "" {
			cfg.WSAuthMode = "none"
		}
	}
	slog.Info(buildinfo.Version())
	d := daemon.New(cfg)
	if err := d.Run(context.Background()); err != nil {
		fmt.Fprintf(os.Stderr, "clauded: %v\n", err)
		os.Exit(1)
	}
}

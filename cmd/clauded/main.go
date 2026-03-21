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
	flag.Parse()
	level := slog.LevelInfo
	if *debug {
		level = slog.LevelDebug
	}
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: level})))
	slog.Info(buildinfo.Version())
	cfg := daemon.DefaultConfig()
	d := daemon.New(cfg)
	if err := d.Run(context.Background()); err != nil {
		fmt.Fprintf(os.Stderr, "clauded: %v\n", err)
		os.Exit(1)
	}
}

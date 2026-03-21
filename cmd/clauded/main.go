package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"

	"github.com/cjthompson/claude-manager/internal/daemon"
)

func main() {
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo})))
	cfg := daemon.DefaultConfig()
	d := daemon.New(cfg)
	if err := d.Run(context.Background()); err != nil {
		fmt.Fprintf(os.Stderr, "clauded: %v\n", err)
		os.Exit(1)
	}
}

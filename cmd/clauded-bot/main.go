package main

import (
	"context"
	"flag"
	"fmt"
	"log/slog"
	"os"
	"os/signal"
	"strconv"
	"strings"
	"syscall"

	"github.com/cjthompson/claude-manager/bot"
	"github.com/cjthompson/claude-manager/internal/buildinfo"
)

func main() {
	slog.SetDefault(slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelInfo})))

	botToken := flag.String("token", "", "Telegram bot token (or TELEGRAM_BOT_TOKEN env)")
	daemonWS := flag.String("daemon", "ws://127.0.0.1:7483/ws", "daemon WebSocket URL")
	daemonToken := flag.String("daemon-token", "", "daemon WebSocket bearer token")
	allowedIDs := flag.String("users", "", "comma-separated allowed Telegram user IDs")
	debug := flag.Bool("debug", false, "enable debug logging")
	flag.Parse()

	if *debug {
		slog.SetDefault(slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelDebug})))
	}

	slog.Info(buildinfo.Version())

	token := *botToken
	if token == "" {
		token = os.Getenv("TELEGRAM_BOT_TOKEN")
	}
	if token == "" {
		fmt.Fprintln(os.Stderr, "bot token required: use -token flag or TELEGRAM_BOT_TOKEN env")
		os.Exit(1)
	}

	var userIDs []int64
	if *allowedIDs != "" {
		for _, s := range strings.Split(*allowedIDs, ",") {
			id, err := strconv.ParseInt(strings.TrimSpace(s), 10, 64)
			if err != nil {
				fmt.Fprintf(os.Stderr, "invalid user ID %q: %v\n", s, err)
				os.Exit(1)
			}
			userIDs = append(userIDs, id)
		}
	}

	cfg := bot.Config{
		BotToken:       token,
		AllowedUserIDs: userIDs,
		DaemonWSURL:    *daemonWS,
		DaemonWSToken:  *daemonToken,
	}

	b, err := bot.New(cfg)
	if err != nil {
		fmt.Fprintf(os.Stderr, "clauded-bot: %v\n", err)
		os.Exit(1)
	}

	ctx, cancel := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer cancel()

	slog.Info("bot running", "daemon", *daemonWS)
	if err := b.Run(ctx); err != nil {
		fmt.Fprintf(os.Stderr, "clauded-bot: %v\n", err)
		os.Exit(1)
	}
}

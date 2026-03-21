#!/bin/bash
# Watch clauded and clauded-tui binaries for changes, restart on rebuild.
# Usage: ./scripts/dev-watch.sh [build-dir]
#   build-dir: directory containing clauded and clauded-tui binaries (default: .)

set -euo pipefail

DIR="${1:-.}"
CLAUDED="$DIR/clauded"
TUI="$DIR/clauded-tui"
DAEMON_PID=""
TUI_PID=""

cleanup() {
    echo "[dev-watch] shutting down..."
    [ -n "$TUI_PID" ] && kill "$TUI_PID" 2>/dev/null && wait "$TUI_PID" 2>/dev/null
    [ -n "$DAEMON_PID" ] && kill "$DAEMON_PID" 2>/dev/null && wait "$DAEMON_PID" 2>/dev/null
    exit 0
}
trap cleanup EXIT INT TERM

get_mtime() {
    stat -f %m "$1" 2>/dev/null || echo 0
}

start_daemon() {
    [ -n "$DAEMON_PID" ] && kill "$DAEMON_PID" 2>/dev/null && wait "$DAEMON_PID" 2>/dev/null
    echo "[dev-watch] starting clauded (debug mode)..."
    "$CLAUDED" -debug &
    DAEMON_PID=$!
    sleep 1  # let socket come up
}

start_tui() {
    [ -n "$TUI_PID" ] && kill "$TUI_PID" 2>/dev/null && wait "$TUI_PID" 2>/dev/null
    if [ -f "$TUI" ]; then
        echo "[dev-watch] starting clauded-tui..."
        # Run TUI in a new iTerm tab if available, otherwise skip
        if command -v osascript &>/dev/null; then
            osascript -e "
                tell application \"iTerm\"
                    tell current window
                        create tab with default profile
                        tell current session
                            write text \"cd $(pwd) && $TUI\"
                        end tell
                    end tell
                end tell
            " 2>/dev/null && TUI_PID="" && return  # iTerm manages its own process
        fi
        # Fallback: just note the path
        echo "[dev-watch] TUI binary updated. Run manually: $TUI"
    fi
}

# Initial start
if [ ! -f "$CLAUDED" ]; then
    echo "[dev-watch] Error: $CLAUDED not found. Run 'make' first."
    exit 1
fi

start_daemon
DAEMON_MTIME=$(get_mtime "$CLAUDED")
TUI_MTIME=$(get_mtime "$TUI" 2>/dev/null || echo 0)

echo "[dev-watch] watching for binary changes... (Ctrl+C to stop)"

while true; do
    sleep 2

    NEW_DAEMON_MTIME=$(get_mtime "$CLAUDED")
    if [ "$NEW_DAEMON_MTIME" != "$DAEMON_MTIME" ]; then
        echo "[dev-watch] clauded binary changed, restarting..."
        DAEMON_MTIME="$NEW_DAEMON_MTIME"
        start_daemon
    fi

    if [ -f "$TUI" ]; then
        NEW_TUI_MTIME=$(get_mtime "$TUI")
        if [ "$NEW_TUI_MTIME" != "$TUI_MTIME" ]; then
            echo "[dev-watch] clauded-tui binary changed"
            TUI_MTIME="$NEW_TUI_MTIME"
            start_tui
        fi
    fi

    # Check if daemon is still alive
    if [ -n "$DAEMON_PID" ] && ! kill -0 "$DAEMON_PID" 2>/dev/null; then
        echo "[dev-watch] clauded exited unexpectedly, restarting..."
        start_daemon
    fi
done

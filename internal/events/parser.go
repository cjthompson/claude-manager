package events

import (
	"bufio"
	"encoding/json"
	"io"
	"log/slog"
)

// Parse reads NDJSON lines from r and sends parsed events to ch.
// Returns when r reaches EOF. Malformed lines are logged and skipped.
// The caller is responsible for closing ch after Parse returns.
func Parse(r io.Reader, ch chan<- RawStreamEvent) error {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)

	for scanner.Scan() {
		line := scanner.Bytes()
		if len(line) == 0 {
			continue
		}

		var ev RawStreamEvent
		if err := json.Unmarshal(line, &ev); err != nil {
			slog.Debug("skipping malformed NDJSON line", "error", err, "line", string(line[:min(len(line), 200)]))
			continue
		}

		ch <- ev
	}

	return scanner.Err()
}

BUILD_TIME := $(shell date -u '+%Y-%m-%dT%H:%M:%SZ')
LDFLAGS := -X github.com/cjthompson/claude-manager/internal/buildinfo.buildTime=$(BUILD_TIME)

all: clauded clauded-tui

clauded:
	go build -ldflags "$(LDFLAGS)" -o clauded ./cmd/clauded/

clauded-tui:
	go build -ldflags "$(LDFLAGS)" -o clauded-tui ./cmd/clauded-tui/

clean:
	rm -f clauded clauded-tui

.PHONY: all clean clauded clauded-tui

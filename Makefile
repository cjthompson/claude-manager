BUILD_TIME := $(shell date -u '+%Y-%m-%dT%H:%M:%SZ')
LDFLAGS := -X github.com/cjthompson/claude-manager/internal/buildinfo.buildTime=$(BUILD_TIME)

all: clauded clauded-tui clauded-hook

clauded:
	go build -ldflags "$(LDFLAGS)" -o clauded ./cmd/clauded/

clauded-tui:
	go build -ldflags "$(LDFLAGS)" -o clauded-tui ./cmd/clauded-tui/

clauded-hook:
	go build -ldflags "$(LDFLAGS)" -o clauded-hook ./cmd/clauded-hook/

clean:
	rm -f clauded clauded-tui clauded-hook

.PHONY: all clean clauded clauded-tui clauded-hook

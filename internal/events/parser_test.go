package events_test

import (
	"strings"
	"testing"

	"github.com/cjthompson/claude-manager/internal/events"
)

func TestParseAssistantTextEvent(t *testing.T) {
	t.Parallel()
	input := `{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Hello world"}]}}`
	ch := make(chan events.RawStreamEvent, 10)
	err := events.Parse(strings.NewReader(input), ch)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	close(ch)
	ev := <-ch
	if ev.Type != events.EventTypeAssistant {
		t.Errorf("expected type assistant, got %s", ev.Type)
	}
	if ev.Message == nil {
		t.Fatal("expected message, got nil")
	}
	if len(ev.Message.Content) != 1 {
		t.Fatalf("expected 1 content block, got %d", len(ev.Message.Content))
	}
	if ev.Message.Content[0].Text != "Hello world" {
		t.Errorf("expected 'Hello world', got %q", ev.Message.Content[0].Text)
	}
}

func TestParseToolUseEvent(t *testing.T) {
	t.Parallel()
	input := `{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_123","name":"Bash","input":{"command":"ls -la","description":"List files"}}]}}`
	ch := make(chan events.RawStreamEvent, 10)
	err := events.Parse(strings.NewReader(input), ch)
	if err != nil { t.Fatalf("unexpected error: %v", err) }
	close(ch)
	ev := <-ch
	block := ev.Message.Content[0]
	if block.Type != events.ContentTypeToolUse { t.Errorf("expected tool_use, got %s", block.Type) }
	if block.Name != "Bash" { t.Errorf("expected Bash, got %s", block.Name) }
	if block.Input["command"] != "ls -la" { t.Errorf("expected 'ls -la', got %v", block.Input["command"]) }
}

func TestParseToolResultEvent(t *testing.T) {
	t.Parallel()
	input := `{"type":"user","message":{"role":"user","content":[{"type":"tool_result","tool_use_id":"toolu_123","content":"file1.go\nfile2.go"}]}}`
	ch := make(chan events.RawStreamEvent, 10)
	err := events.Parse(strings.NewReader(input), ch)
	if err != nil { t.Fatalf("unexpected error: %v", err) }
	close(ch)
	ev := <-ch
	if ev.Type != events.EventTypeUser { t.Errorf("expected user, got %s", ev.Type) }
	block := ev.Message.Content[0]
	if block.ToolUseID != "toolu_123" { t.Errorf("expected toolu_123, got %s", block.ToolUseID) }
}

func TestParseSystemInitEvent(t *testing.T) {
	t.Parallel()
	input := `{"type":"system","subtype":"init","session_id":"abc-123","model":"claude-opus-4-6"}`
	ch := make(chan events.RawStreamEvent, 10)
	err := events.Parse(strings.NewReader(input), ch)
	if err != nil { t.Fatalf("unexpected error: %v", err) }
	close(ch)
	ev := <-ch
	if ev.Type != events.EventTypeSystem { t.Errorf("expected system, got %s", ev.Type) }
	if ev.Subtype != string(events.SystemSubtypeInit) { t.Errorf("expected init, got %s", ev.Subtype) }
	if ev.SessionID != "abc-123" { t.Errorf("expected abc-123, got %s", ev.SessionID) }
}

func TestParseResultEvent(t *testing.T) {
	t.Parallel()
	input := `{"type":"result","subtype":"success","is_error":false,"duration_ms":5000,"result":"Done.","stop_reason":"end_turn","usage":{"input_tokens":100,"output_tokens":50}}`
	ch := make(chan events.RawStreamEvent, 10)
	err := events.Parse(strings.NewReader(input), ch)
	if err != nil { t.Fatalf("unexpected error: %v", err) }
	close(ch)
	ev := <-ch
	if ev.Type != events.EventTypeResult { t.Errorf("expected result, got %s", ev.Type) }
	if ev.DurationMS != 5000 { t.Errorf("expected 5000ms, got %d", ev.DurationMS) }
	if ev.Usage == nil || ev.Usage.InputTokens != 100 { t.Errorf("expected 100 input tokens, got %v", ev.Usage) }
}

func TestParseMultipleEvents(t *testing.T) {
	t.Parallel()
	input := `{"type":"system","subtype":"init","session_id":"s1"}
{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"Hi"}]}}
{"type":"result","result":"Done."}`
	ch := make(chan events.RawStreamEvent, 10)
	err := events.Parse(strings.NewReader(input), ch)
	if err != nil { t.Fatalf("unexpected error: %v", err) }
	close(ch)
	var collected []events.RawStreamEvent
	for ev := range ch { collected = append(collected, ev) }
	if len(collected) != 3 { t.Fatalf("expected 3 events, got %d", len(collected)) }
}

func TestParseMalformedLineSkipped(t *testing.T) {
	t.Parallel()
	input := `not valid json
{"type":"result","result":"Done."}`
	ch := make(chan events.RawStreamEvent, 10)
	err := events.Parse(strings.NewReader(input), ch)
	if err != nil { t.Fatalf("unexpected error: %v", err) }
	close(ch)
	var collected []events.RawStreamEvent
	for ev := range ch { collected = append(collected, ev) }
	if len(collected) != 1 { t.Fatalf("expected 1 event (malformed skipped), got %d", len(collected)) }
}

func TestParseResultWithModelUsage(t *testing.T) {
	input := `{"type":"result","subtype":"success","is_error":false,"total_cost_usd":0.095,"modelUsage":{"claude-opus-4-6[1m]":{"inputTokens":3,"outputTokens":6,"cacheReadInputTokens":13021,"cacheCreationInputTokens":12090,"contextWindow":1000000,"maxOutputTokens":64000,"costUSD":0.082}},"session_id":"abc123"}` + "\n"
	ch := make(chan events.RawStreamEvent, 10)
	err := events.Parse(strings.NewReader(input), ch)
	if err != nil {
		t.Fatalf("parse error: %v", err)
	}
	close(ch)
	ev := <-ch
	if ev.Type != events.EventTypeResult {
		t.Fatalf("expected result, got %s", ev.Type)
	}
	if ev.TotalCostUSD != 0.095 {
		t.Errorf("expected cost 0.095, got %f", ev.TotalCostUSD)
	}
	mu, ok := ev.ModelUsage["claude-opus-4-6[1m]"]
	if !ok {
		t.Fatal("missing modelUsage entry")
	}
	if mu.ContextWindow != 1000000 {
		t.Errorf("expected context window 1000000, got %d", mu.ContextWindow)
	}
}

func TestParseEmptyLinesSkipped(t *testing.T) {
	t.Parallel()
	input := `
{"type":"result","result":"Done."}

`
	ch := make(chan events.RawStreamEvent, 10)
	err := events.Parse(strings.NewReader(input), ch)
	if err != nil { t.Fatalf("unexpected error: %v", err) }
	close(ch)
	var collected []events.RawStreamEvent
	for ev := range ch { collected = append(collected, ev) }
	if len(collected) != 1 { t.Fatalf("expected 1 event, got %d", len(collected)) }
}

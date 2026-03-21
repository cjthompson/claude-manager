package events_test

import (
	"testing"
	"time"

	"github.com/cjthompson/claude-manager/internal/events"
)

func TestBusSubscribeAndPublish(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	ch, id := bus.Subscribe(10)
	defer bus.Unsubscribe(id)
	ev := events.Event{Type: events.DaemonEventTextDelta, AgentID: "agent-1", Text: "hello"}
	bus.Publish(ev)
	select {
	case got := <-ch:
		if got.Text != "hello" { t.Errorf("expected 'hello', got %q", got.Text) }
	case <-time.After(time.Second):
		t.Fatal("timed out waiting for event")
	}
}

func TestBusMultipleSubscribers(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	ch1, id1 := bus.Subscribe(10)
	defer bus.Unsubscribe(id1)
	ch2, id2 := bus.Subscribe(10)
	defer bus.Unsubscribe(id2)
	ev := events.Event{Type: events.DaemonEventTextDelta, Text: "broadcast"}
	bus.Publish(ev)
	for _, ch := range []<-chan events.Event{ch1, ch2} {
		select {
		case got := <-ch:
			if got.Text != "broadcast" { t.Errorf("expected 'broadcast', got %q", got.Text) }
		case <-time.After(time.Second):
			t.Fatal("timed out")
		}
	}
}

func TestBusDropOldestWhenFull(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	ch, id := bus.Subscribe(2)
	defer bus.Unsubscribe(id)
	bus.Publish(events.Event{Type: events.DaemonEventTextDelta, Text: "first"})
	bus.Publish(events.Event{Type: events.DaemonEventTextDelta, Text: "second"})
	bus.Publish(events.Event{Type: events.DaemonEventTextDelta, Text: "third"})
	got1 := <-ch
	got2 := <-ch
	if got1.Text != "second" { t.Errorf("expected 'second', got %q", got1.Text) }
	if got2.Text != "third" { t.Errorf("expected 'third', got %q", got2.Text) }
}

func TestBusUnsubscribe(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	_, id := bus.Subscribe(10)
	bus.Unsubscribe(id)
	bus.Publish(events.Event{Type: events.DaemonEventTextDelta, Text: "ignored"})
}

func TestBusDroppedCount(t *testing.T) {
	t.Parallel()
	bus := events.NewBus()
	_, id := bus.Subscribe(1)
	defer bus.Unsubscribe(id)
	bus.Publish(events.Event{Text: "a"})
	bus.Publish(events.Event{Text: "b"})
	bus.Publish(events.Event{Text: "c"})
	if got := bus.Dropped(id); got != 2 { t.Errorf("expected 2 dropped, got %d", got) }
}

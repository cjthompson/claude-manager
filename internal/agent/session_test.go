package agent

import (
	"path/filepath"
	"testing"
	"time"
)

func TestSessionStore(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	path := filepath.Join(dir, "sessions.json")

	store := NewSessionStore(path)
	store.Save(SessionEntry{
		AgentID:   "agent-abc123",
		SessionID: "sess-1",
		Prompt:    "test prompt",
		WorkDir:   "/tmp/test",
		Started:   time.Now(),
		State:     "waiting_input",
	})

	if err := store.Flush(); err != nil {
		t.Fatalf("flush: %v", err)
	}

	store2 := NewSessionStore(path)
	if err := store2.Load(); err != nil {
		t.Fatalf("load: %v", err)
	}

	entries := store2.List()
	if len(entries) != 1 {
		t.Fatalf("expected 1 entry, got %d", len(entries))
	}
	if entries[0].SessionID != "sess-1" {
		t.Errorf("expected sess-1, got %s", entries[0].SessionID)
	}

	store2.Delete("agent-abc123")
	if err := store2.Flush(); err != nil {
		t.Fatal(err)
	}

	store3 := NewSessionStore(path)
	if err := store3.Load(); err != nil {
		t.Fatal(err)
	}
	if len(store3.List()) != 0 {
		t.Error("expected 0 entries after delete")
	}
}

func TestSessionStoreLoadMissing(t *testing.T) {
	t.Parallel()
	store := NewSessionStore(filepath.Join(t.TempDir(), "nonexistent.json"))
	if err := store.Load(); err != nil {
		t.Fatalf("load missing file should not error: %v", err)
	}
	if len(store.List()) != 0 {
		t.Error("expected empty list")
	}
}

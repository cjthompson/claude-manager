package transport

import (
	"testing"
)

func TestWebSocketRejectsNonLoopbackNoAuth(t *testing.T) {
	_, err := NewWebSocketServer("0.0.0.0:0", "none", "", nil, nil, nil)
	if err == nil {
		t.Error("expected error for non-loopback with no auth")
	}
}

func TestWebSocketAllowsLoopbackNoAuth(t *testing.T) {
	ws, err := NewWebSocketServer("127.0.0.1:0", "none", "", nil, nil, nil)
	if err != nil {
		t.Errorf("unexpected error for loopback with no auth: %v", err)
	}
	if ws != nil {
		ws.Close()
	}
}

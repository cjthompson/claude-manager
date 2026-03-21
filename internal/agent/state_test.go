package agent_test

import (
	"testing"

	"github.com/cjthompson/claude-manager/internal/agent"
)

func TestStateTransitions(t *testing.T) {
	t.Parallel()
	tests := []struct {
		name      string
		from      agent.State
		event     agent.StateEvent
		wantState agent.State
		wantErr   bool
	}{
		{"idle to running", agent.StateIdle, agent.EventStarted, agent.StateRunning, false},
		{"running to done", agent.StateRunning, agent.EventCompleted, agent.StateDone, false},
		{"running to error", agent.StateRunning, agent.EventErrored, agent.StateError, false},
		{"idle to done invalid", agent.StateIdle, agent.EventCompleted, agent.StateIdle, true},
		{"done to running invalid", agent.StateDone, agent.EventStarted, agent.StateDone, true},
		{"error to running invalid", agent.StateError, agent.EventStarted, agent.StateError, true},
		{"running to waiting_input", agent.StateRunning, agent.EventTurnComplete, agent.StateWaitingInput, false},
		{"waiting_input to running", agent.StateWaitingInput, agent.EventInputSent, agent.StateRunning, false},
		{"waiting_input to done", agent.StateWaitingInput, agent.EventCompleted, agent.StateDone, false},
		{"waiting_input to error", agent.StateWaitingInput, agent.EventErrored, agent.StateError, false},
		{"waiting_input started invalid", agent.StateWaitingInput, agent.EventStarted, agent.StateWaitingInput, true},
		{"running to waiting_permission", agent.StateRunning, agent.EventPermissionRequested, agent.StateWaitingPermission, false},
		{"waiting_permission to running", agent.StateWaitingPermission, agent.EventPermissionResolved, agent.StateRunning, false},
		{"waiting_permission to error", agent.StateWaitingPermission, agent.EventErrored, agent.StateError, false},
		{"waiting_permission completed invalid", agent.StateWaitingPermission, agent.EventCompleted, agent.StateWaitingPermission, true},
	}
	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			sm := agent.NewStateMachine(tc.from)
			err := sm.Transition(tc.event)
			if tc.wantErr && err == nil {
				t.Error("expected error, got nil")
			}
			if !tc.wantErr && err != nil {
				t.Errorf("unexpected error: %v", err)
			}
			if sm.Current() != tc.wantState {
				t.Errorf("expected state %s, got %s", tc.wantState, sm.Current())
			}
		})
	}
}

func TestStateMachineString(t *testing.T) {
	t.Parallel()
	sm := agent.NewStateMachine(agent.StateIdle)
	if sm.Current().String() != "idle" {
		t.Errorf("expected 'idle', got %q", sm.Current().String())
	}
}

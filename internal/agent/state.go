package agent

import (
	"fmt"
	"sync"
)

// State represents the lifecycle state of an agent.
type State string

const (
	StateIdle              State = "idle"
	StateRunning           State = "running"
	StateWaitingInput      State = "waiting_input"
	StateWaitingPermission State = "waiting_permission"
	StateDone              State = "done"
	StateError             State = "error"
)

// String implements the Stringer interface.
func (s State) String() string { return string(s) }

// StateEvent represents a lifecycle event that triggers a state transition.
type StateEvent string

const (
	EventStarted             StateEvent = "started"
	EventCompleted           StateEvent = "completed"
	EventErrored             StateEvent = "errored"
	EventTurnComplete        StateEvent = "turn_complete"
	EventInputSent           StateEvent = "input_sent"
	EventPermissionRequested StateEvent = "permission_requested"
	EventPermissionResolved  StateEvent = "permission_resolved"
)

// transitions defines valid state transitions: from state → event → next state.
var transitions = map[State]map[StateEvent]State{
	StateIdle:              {EventStarted: StateRunning},
	StateRunning:           {EventTurnComplete: StateWaitingInput, EventCompleted: StateDone, EventErrored: StateError, EventPermissionRequested: StateWaitingPermission},
	StateWaitingInput:      {EventInputSent: StateRunning, EventCompleted: StateDone, EventErrored: StateError},
	StateWaitingPermission: {EventPermissionResolved: StateRunning, EventErrored: StateError},
}

// StateMachine manages agent state with validated transitions.
// It is safe for concurrent reads and writes.
type StateMachine struct {
	mu      sync.RWMutex
	current State
}

// NewStateMachine creates a new StateMachine with the given initial state.
func NewStateMachine(initial State) *StateMachine {
	return &StateMachine{current: initial}
}

// Current returns the current state. Safe for concurrent access.
func (sm *StateMachine) Current() State {
	sm.mu.RLock()
	defer sm.mu.RUnlock()
	return sm.current
}

// Transition attempts to move to the next state for the given event.
// Returns an error if the transition is not allowed from the current state.
func (sm *StateMachine) Transition(event StateEvent) error {
	sm.mu.Lock()
	defer sm.mu.Unlock()
	allowed, ok := transitions[sm.current]
	if !ok {
		return fmt.Errorf("no transitions from state %s", sm.current)
	}
	next, ok := allowed[event]
	if !ok {
		return fmt.Errorf("invalid transition: %s + %s", sm.current, event)
	}
	sm.current = next
	return nil
}

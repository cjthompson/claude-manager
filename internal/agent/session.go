package agent

import (
	"encoding/json"
	"os"
	"sync"
	"time"
)

type SessionEntry struct {
	AgentID   string    `json:"agent_id"`
	SessionID string    `json:"session_id"`
	Prompt    string    `json:"prompt"`
	WorkDir   string    `json:"working_dir"`
	Started   time.Time `json:"started"`
	State     string    `json:"state"`
}

type SessionStore struct {
	mu       sync.RWMutex
	path     string
	sessions map[string]SessionEntry
}

func NewSessionStore(path string) *SessionStore {
	return &SessionStore{path: path, sessions: make(map[string]SessionEntry)}
}

func (s *SessionStore) Load() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	data, err := os.ReadFile(s.path)
	if err != nil {
		if os.IsNotExist(err) {
			return nil
		}
		return err
	}
	return json.Unmarshal(data, &s.sessions)
}

func (s *SessionStore) Save(entry SessionEntry) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.sessions[entry.AgentID] = entry
}

func (s *SessionStore) Delete(agentID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.sessions, agentID)
}

func (s *SessionStore) List() []SessionEntry {
	s.mu.RLock()
	defer s.mu.RUnlock()
	result := make([]SessionEntry, 0, len(s.sessions))
	for _, e := range s.sessions {
		result = append(result, e)
	}
	return result
}

func (s *SessionStore) Flush() error {
	s.mu.RLock()
	defer s.mu.RUnlock()
	data, err := json.MarshalIndent(s.sessions, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')
	return os.WriteFile(s.path, data, 0600)
}

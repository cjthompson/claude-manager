package client

type AgentInfo struct {
	ID      string `json:"id"`
	Prompt  string `json:"prompt"`
	State   string `json:"state"`
	Started string `json:"started"`
}

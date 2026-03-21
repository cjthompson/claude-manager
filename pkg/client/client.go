package client

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net"
	"sync"
	"sync/atomic"

	"github.com/cjthompson/claude-manager/internal/events"
	"github.com/cjthompson/claude-manager/internal/transport"
)

type Client struct {
	conn      net.Conn
	scanner   *bufio.Scanner
	mu        sync.Mutex
	nextID    atomic.Int64
	Events    chan events.Event
	responses chan transport.Response
}

func Dial(sockPath string) (*Client, error) {
	conn, err := net.Dial("unix", sockPath)
	if err != nil {
		return nil, fmt.Errorf("connect to daemon: %w", err)
	}
	c := &Client{
		conn:      conn,
		scanner:   bufio.NewScanner(conn),
		Events:    make(chan events.Event, 512),
		responses: make(chan transport.Response, 32),
	}
	c.scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	go c.readLoop()
	return c, nil
}

func (c *Client) readLoop() {
	defer close(c.Events)
	defer close(c.responses)
	for c.scanner.Scan() {
		line := c.scanner.Bytes()
		var raw map[string]json.RawMessage
		if err := json.Unmarshal(line, &raw); err != nil {
			continue
		}
		var typeStr string
		if t, ok := raw["type"]; ok {
			json.Unmarshal(t, &typeStr)
		}
		switch transport.ResponseType(typeStr) {
		case transport.RespPong, transport.RespListResult, transport.RespSpawnResult,
			transport.RespSyncResult, transport.RespStatsResult, transport.RespPermissionDecision,
			transport.RespError:
			var resp transport.Response
			json.Unmarshal(line, &resp)
			select {
			case c.responses <- resp:
			default:
			}
		default:
			var ev events.Event
			json.Unmarshal(line, &ev)
			select {
			case c.Events <- ev:
			default:
			}
		}
	}
}

func (c *Client) send(cmd transport.Command) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	data, err := json.Marshal(cmd)
	if err != nil {
		return err
	}
	data = append(data, '\n')
	_, err = c.conn.Write(data)
	return err
}

func (c *Client) waitResponse(id string) (transport.Response, error) {
	for resp := range c.responses {
		if resp.ID == id {
			if resp.Type == transport.RespError {
				return resp, fmt.Errorf("daemon error: %s", resp.Error)
			}
			return resp, nil
		}
	}
	return transport.Response{}, fmt.Errorf("connection closed")
}

func (c *Client) newID() string { return fmt.Sprintf("req-%d", c.nextID.Add(1)) }

func (c *Client) Ping() error {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdPing, ID: id}); err != nil {
		return err
	}
	_, err := c.waitResponse(id)
	return err
}

func (c *Client) Spawn(prompt, workDir string) (string, error) {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdSpawn, ID: id, Prompt: prompt, WorkDir: workDir}); err != nil {
		return "", err
	}
	resp, err := c.waitResponse(id)
	if err != nil {
		return "", err
	}
	return resp.AgentID, nil
}

func (c *Client) Kill(agentID string) error {
	id := c.newID()
	return c.send(transport.Command{Type: transport.CmdKill, ID: id, AgentID: agentID})
}

func (c *Client) List() error {
	id := c.newID()
	return c.send(transport.Command{Type: transport.CmdList, ID: id})
}

func (c *Client) SendInput(agentID, text string) error {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdInput, ID: id, AgentID: agentID, Text: text}); err != nil {
		return err
	}
	_, err := c.waitResponse(id)
	return err
}

func (c *Client) CloseAgent(agentID string) error {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdClose, ID: id, AgentID: agentID}); err != nil {
		return err
	}
	_, err := c.waitResponse(id)
	return err
}

func (c *Client) Resume(sessionID, workDir string) (string, error) {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdResume, ID: id, SessionID: sessionID, WorkDir: workDir}); err != nil {
		return "", err
	}
	resp, err := c.waitResponse(id)
	if err != nil {
		return "", err
	}
	return resp.AgentID, nil
}

func (c *Client) RespondPermission(agentID, decision string) error {
	id := c.newID()
	if err := c.send(transport.Command{Type: transport.CmdPermissionResponse, ID: id, AgentID: agentID, Decision: decision}); err != nil {
		return err
	}
	_, err := c.waitResponse(id)
	return err
}

func (c *Client) Close() error { return c.conn.Close() }

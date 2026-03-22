package transport

import (
	"context"
	"encoding/json"
	"fmt"
	"io/fs"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"sync"

	"nhooyr.io/websocket"

	"github.com/cjthompson/claude-manager/internal/events"
)

type WebSocketServer struct {
	httpServer *http.Server
	bus        *events.Bus
	mgr        AgentManager
	authMode   string
	authToken  string
}

func NewWebSocketServer(listen, authMode, authToken string, bus *events.Bus, mgr AgentManager, webFS fs.FS) (*WebSocketServer, error) {
	if authMode == "none" {
		host, _, _ := net.SplitHostPort(listen)
		ip := net.ParseIP(host)
		if ip != nil && !ip.IsLoopback() {
			return nil, fmt.Errorf("WebSocket auth required when listening on non-loopback address %s", host)
		}
	}

	ws := &WebSocketServer{
		bus:       bus,
		mgr:       mgr,
		authMode:  authMode,
		authToken: authToken,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/ws", ws.handleWS)
	if webFS != nil {
		mux.Handle("/", http.FileServer(http.FS(webFS)))
		if dashFS, err := fs.Sub(webFS, "dashboard/dist"); err == nil {
			mux.Handle("/dashboard/", http.StripPrefix("/dashboard/", http.FileServer(http.FS(dashFS))))
		}
	}

	ws.httpServer = &http.Server{
		Addr:    listen,
		Handler: mux,
	}

	return ws, nil
}

func (ws *WebSocketServer) Serve(ctx context.Context) {
	go func() {
		<-ctx.Done()
		ws.httpServer.Close()
	}()
	if err := ws.httpServer.ListenAndServe(); err != http.ErrServerClosed {
		slog.Error("websocket server error", "error", err)
	}
}

func (ws *WebSocketServer) Close() error {
	return ws.httpServer.Close()
}

func (ws *WebSocketServer) handleWS(w http.ResponseWriter, r *http.Request) {
	// Auth check
	if ws.authMode == "bearer" && ws.authToken != "" {
		auth := r.Header.Get("Authorization")
		tokenFromHeader := strings.TrimPrefix(auth, "Bearer ")
		tokenFromQuery := r.URL.Query().Get("token")
		if tokenFromHeader != ws.authToken && tokenFromQuery != ws.authToken {
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}
	}

	conn, err := websocket.Accept(w, r, &websocket.AcceptOptions{
		InsecureSkipVerify: true,
	})
	if err != nil {
		slog.Debug("websocket accept error", "error", err)
		return
	}
	defer conn.CloseNow()

	ctx := r.Context()
	ch, subID := ws.bus.Subscribe(512)
	defer ws.bus.Unsubscribe(subID)

	var writeMu sync.Mutex
	writeLine := func(v any) error {
		writeMu.Lock()
		defer writeMu.Unlock()
		data, err := json.Marshal(v)
		if err != nil {
			return err
		}
		return conn.Write(ctx, websocket.MessageText, data)
	}

	connCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	// Forward events
	go func() {
		for {
			select {
			case <-connCtx.Done():
				return
			case ev, ok := <-ch:
				if !ok {
					return
				}
				if err := writeLine(ev); err != nil {
					slog.Debug("websocket write error", "error", err)
					cancel()
					return
				}
			}
		}
	}()

	// Read commands
	for {
		_, data, err := conn.Read(connCtx)
		if err != nil {
			return
		}
		var cmd Command
		if err := json.Unmarshal(data, &cmd); err != nil {
			slog.Debug("websocket malformed command", "error", err)
			continue
		}
		HandleCommand(connCtx, ws.mgr, cmd, writeLine)
	}
}

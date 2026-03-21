package events

import (
	"crypto/rand"
	"encoding/hex"
	"sync"
	"sync/atomic"
)

type Bus struct {
	mu          sync.RWMutex
	subscribers map[string]*subscriber
}

type subscriber struct {
	ch      chan Event
	dropped atomic.Int64
}

func NewBus() *Bus {
	return &Bus{subscribers: make(map[string]*subscriber)}
}

func (b *Bus) Subscribe(bufferSize int) (<-chan Event, string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	id := randomID()
	sub := &subscriber{ch: make(chan Event, bufferSize)}
	b.subscribers[id] = sub
	return sub.ch, id
}

func (b *Bus) Unsubscribe(id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if sub, ok := b.subscribers[id]; ok {
		close(sub.ch)
		delete(b.subscribers, id)
	}
}

func (b *Bus) Publish(ev Event) {
	b.mu.RLock()
	defer b.mu.RUnlock()
	for _, sub := range b.subscribers {
		select {
		case sub.ch <- ev:
		default:
			<-sub.ch
			sub.ch <- ev
			sub.dropped.Add(1)
		}
	}
}

func (b *Bus) Dropped(id string) int64 {
	b.mu.RLock()
	defer b.mu.RUnlock()
	if sub, ok := b.subscribers[id]; ok {
		return sub.dropped.Load()
	}
	return 0
}

func randomID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

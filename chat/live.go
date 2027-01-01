package main

import (
	"encoding/json"
	"sync"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tools/subscriptions"
	"github.com/pocketbase/pocketbase/tools/types"
)

// The topic the page subscribes to on PocketBase's realtime connection.
const topic = "chat"

const (
	pingEvery    = 25 * time.Second
	offlineAfter = 8 * time.Second // a page that reloads never shows as gone
)

type event map[string]any

// A hub sends events to the connections of chosen users, over PocketBase's
// realtime (SSE), and knows who is online.
type hub struct {
	app        core.App
	onPresence func(user string, online bool)

	mu    sync.Mutex
	conns map[string]*conn           // by connection id
	users map[string]map[string]bool // user id -> connection ids
	gone  map[string]*time.Timer     // users on their way offline

	closed  bool           // the program is ending
	leaving sync.WaitGroup // users being written down as offline right now
}

type conn struct {
	client subscriptions.Client
	user   string
	out    chan []byte
	done   chan struct{}
}

func newHub(app core.App) *hub {
	h := &hub{app: app, conns: map[string]*conn{}, users: map[string]map[string]bool{}, gone: map[string]*time.Timer{}}

	app.OnRealtimeConnectRequest().BindFunc(func(e *core.RealtimeConnectRequestEvent) error {
		e.MaxTimeout = 12 * time.Hour
		// PocketBase wants the subscribe request from the same address as the
		// connection. Mobile networks change addresses between two requests;
		// the connection's id is a 40-character secret, which is enough.
		e.Client.Unset(apis.RealtimeClientIPKey)
		c := &conn{client: e.Client, out: make(chan []byte, 256), done: make(chan struct{})}
		h.mu.Lock()
		h.conns[e.Client.Id()] = c
		h.mu.Unlock()
		go c.pump()
		defer func() {
			close(c.done)
			h.drop(e.Client.Id())
		}()
		return e.Next()
	})

	app.OnRealtimeSubscribeRequest().BindFunc(func(e *core.RealtimeSubscribeRequestEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		if e.Auth != nil && e.Auth.Collection().Name == "users" && !e.Auth.GetBool("blocked") {
			h.attach(e.Client.Id(), e.Auth.Id)
		}
		return nil
	})

	// The timers below use the database, which is closed at the end of this hook.
	app.OnTerminate().BindFunc(func(e *core.TerminateEvent) error {
		h.close()
		return e.Next()
	})
	return h
}

// close stops the timers and waits for those at work.
func (h *hub) close() {
	h.mu.Lock()
	h.closed = true
	for _, t := range h.gone {
		t.Stop()
	}
	h.mu.Unlock()
	h.leaving.Wait()
}

// pump writes one connection's events in order, and a ping when there are
// none: it keeps the line open and lets the page notice a dead one.
func (c *conn) pump() {
	ping := time.NewTicker(pingEvery)
	defer ping.Stop()
	for {
		select {
		case <-c.done:
			return
		case data := <-c.out:
			c.client.Send(subscriptions.Message{Name: topic, Data: data})
		case <-ping.C:
			if c.client.HasSubscription(topic) {
				c.client.Send(subscriptions.Message{Name: topic, Data: []byte(`{"type":"ping"}`)})
			}
		}
	}
}

func (h *hub) attach(id, user string) {
	h.mu.Lock()
	c := h.conns[id]
	if c == nil || c.user != "" {
		h.mu.Unlock()
		return
	}
	c.user = user
	if h.users[user] == nil {
		h.users[user] = map[string]bool{}
	}
	h.users[user][id] = true
	first := len(h.users[user]) == 1
	if t := h.gone[user]; t != nil {
		t.Stop()
		delete(h.gone, user)
		first = false
	}
	h.mu.Unlock()
	if first {
		h.onPresence(user, true)
	}
}

func (h *hub) drop(id string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	c := h.conns[id]
	if c == nil {
		return
	}
	delete(h.conns, id)
	user := c.user
	if user == "" {
		return
	}
	delete(h.users[user], id)
	if len(h.users[user]) > 0 {
		return
	}
	delete(h.users, user)
	if h.closed {
		return
	}
	var t *time.Timer
	t = time.AfterFunc(offlineAfter, func() {
		h.mu.Lock()
		if h.closed || h.gone[user] != t { // back in the meantime
			h.mu.Unlock()
			return
		}
		delete(h.gone, user)
		h.leaving.Add(1)
		h.mu.Unlock()
		defer h.leaving.Done()
		if u, err := h.app.FindRecordById("users", user); err == nil {
			u.Set("last_seen", types.NowDateTime())
			_ = h.app.SaveNoValidate(u)
		}
		h.onPresence(user, false)
	})
	h.gone[user] = t
}

func (h *hub) online(user string) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.users[user]) > 0 || h.gone[user] != nil
}

func (h *hub) onlineUsers() []string {
	h.mu.Lock()
	defer h.mu.Unlock()
	ids := make([]string, 0, len(h.users))
	for id := range h.users {
		ids = append(ids, id)
	}
	return ids
}

// send queues an event for every connection of the users. A connection that
// has fallen far behind is closed; its page connects again and catches up.
func (h *hub) send(users []string, ev event) {
	data, err := json.Marshal(ev)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for _, u := range users {
		for id := range h.users[u] {
			select {
			case h.conns[id].out <- data:
			default:
				go h.app.SubscriptionsBroker().Unregister(id)
			}
		}
	}
}

// kick closes every connection of a user.
func (h *hub) kick(user string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for id := range h.users[user] {
		go h.app.SubscriptionsBroker().Unregister(id)
	}
}

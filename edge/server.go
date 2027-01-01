package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log"
	"mime"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/coder/websocket"
)

type Server struct {
	cfg      Config
	up       *Upstream
	accounts *Accounts
	bundle   *Bundle
	store    *Store
	hub      *Hub
	limiter  *limiter
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, msg string) {
	writeJSON(w, code, map[string]any{"success": false, "message": msg})
}

func ok(w http.ResponseWriter, data any) {
	writeJSON(w, http.StatusOK, map[string]any{"success": true, "data": data})
}

func (s *Server) routes() http.Handler {
	p := "/" + s.cfg.URLPath
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+p+"/edge/status", s.status)
	mux.HandleFunc("GET "+p+"/edge/chat/admins", s.chatAdmins)
	mux.HandleFunc("GET "+p+"/edge/chat/conversations", s.conversations)
	mux.HandleFunc("GET "+p+"/edge/chat/messages", s.messages)
	mux.HandleFunc("POST "+p+"/edge/chat/messages", s.send)
	mux.HandleFunc("POST "+p+"/edge/chat/broadcast", s.broadcast)
	mux.HandleFunc("POST "+p+"/edge/chat/read", s.read)
	mux.HandleFunc("GET "+p+"/edge/chat/media/{id}", s.media)
	mux.HandleFunc("GET "+p+"/edge/chat/ws", s.ws)
	// Nothing else under /edge/ is ours to answer, and none of it is ever
	// passed on: the panel's sync endpoints are for the edge alone.
	mux.HandleFunc(p+"/edge/", func(w http.ResponseWriter, r *http.Request) { fail(w, 404, "Not found") })
	mux.HandleFunc("POST "+p+"/login", s.login)
	mux.HandleFunc("/", s.panel)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Nexra-Edge", "1")
		mux.ServeHTTP(w, r)
	})
}

// ------------------------------------------------------------------ panel

// panel: the panel's pages (the sign-in page, the chat, every screen) always
// come from the copy kept here, so they open at once from inside Iran and
// keep opening when the connection abroad is cut; only the panel's data
// (its API) goes abroad, through the tunnel, and only while it answers.
func (s *Server) panel(w http.ResponseWriter, r *http.Request) {
	p := "/" + s.cfg.URLPath
	page := (r.Method == http.MethodGet || r.Method == http.MethodHead) &&
		(r.URL.Path == p || strings.HasPrefix(r.URL.Path, p+"/"))
	if page && s.bundle.has() {
		rel := strings.TrimPrefix(strings.TrimPrefix(r.URL.Path, p), "/")
		root := s.bundle.root()
		if rel != "" {
			clean := path.Clean("/" + rel)
			file := filepath.Join(root, filepath.FromSlash(clean))
			if st, err := os.Stat(file); err == nil && !st.IsDir() {
				if strings.HasPrefix(clean, "/assets/") {
					w.Header().Set("Cache-Control", "public, max-age=604800, immutable")
				}
				http.ServeFile(w, r, file)
				return
			}
		}
		// A screen of the panel (the browser asks for a page): the app itself,
		// which then loads its data. Anything else is a data request.
		if rel == "" || strings.Contains(r.Header.Get("Accept"), "text/html") {
			w.Header().Set("Cache-Control", "no-store")
			http.ServeFile(w, r, filepath.Join(root, "index.html"))
			return
		}
	}
	if s.up.Up() || !s.bundle.has() {
		s.up.proxy.ServeHTTP(w, r)
		return
	}
	if r.URL.Path == "/" {
		http.Redirect(w, r, p+"/", http.StatusFound)
		return
	}
	fail(w, http.StatusServiceUnavailable, "The panel can't be reached right now. Use the chat.")
}

// login signs in through the panel when it can be reached, and against the
// accounts kept here when it can't; the token is the same kind either way.
func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	body, err := io.ReadAll(io.LimitReader(r.Body, 64<<10))
	if err != nil {
		fail(w, 400, "Bad request")
		return
	}
	r.Body = io.NopCloser(bytes.NewReader(body))
	if err := r.ParseForm(); err != nil {
		fail(w, 400, "Bad request")
		return
	}
	username, password := r.PostForm.Get("username"), r.PostForm.Get("password")
	// A locked admin is refused by the panel; here they get the chat only.
	locked := false
	if acc, found := s.accounts.get(username); found && acc.SuspendedReason != "" {
		locked = true
	}
	if s.up.Up() && !locked {
		if s.forwardLogin(w, r, body) {
			return
		}
	}
	ip := clientIP(r)
	if !s.limiter.allow("login:"+ip, 10) {
		fail(w, http.StatusTooManyRequests, "Too many attempts. Try again in a minute.")
		return
	}
	if !s.accounts.ready() {
		fail(w, http.StatusServiceUnavailable, "The panel can't be reached right now. Try again shortly.")
		return
	}
	acc, good := s.accounts.check(username, password)
	if !good {
		fail(w, http.StatusUnauthorized, "Incorrect username or password")
		return
	}
	if acc.SuspendedReason != "" && (acc.Role != "admin" || acc.WhiteLabel) {
		fail(w, http.StatusForbidden, acc.SuspendedMsg)
		return
	}
	token, err := s.issueToken(acc)
	if err != nil {
		fail(w, 500, "Sign-in failed")
		return
	}
	if acc.SuspendedReason != "" {
		log.Printf("signed in for the chat only (locked in the panel): %s", acc.Username)
	} else {
		log.Printf("signed in here while the panel is away: %s", acc.Username)
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"success": true, "message": "Login successful",
		"data": map[string]any{"access_token": token, "token_type": "bearer"},
	})
}

// forwardLogin sends the sign-in to the panel; false when the panel didn't
// answer at all, so the edge answers instead.
func (s *Server) forwardLogin(w http.ResponseWriter, r *http.Request, body []byte) bool {
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.cfg.Upstream+r.URL.RequestURI(), bytes.NewReader(body))
	if err != nil {
		return false
	}
	req.Host = s.cfg.UpstreamSNI
	req.Header.Set("Content-Type", r.Header.Get("Content-Type"))
	req.Header.Set("X-Forwarded-For", clientIP(r))
	resp, err := s.up.client.Do(req)
	if err != nil {
		log.Printf("login via panel: %v", err)
		s.up.markFailure()
		return false
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 502 && resp.StatusCode <= 504 {
		return false
	}
	for _, h := range []string{"Content-Type", "Set-Cookie"} {
		for _, v := range resp.Header.Values(h) {
			w.Header().Add(h, v)
		}
	}
	w.WriteHeader(resp.StatusCode)
	_, _ = io.Copy(w, io.LimitReader(resp.Body, 1<<20))
	return true
}

// ------------------------------------------------------------------ chat

func (s *Server) status(w http.ResponseWriter, r *http.Request) {
	out := map[string]any{"edge": true, "upstream": s.up.Up(), "ready": s.accounts.ready()}
	if who := s.who(r); who != nil {
		me := map[string]any{"username": who.Username, "role": who.Role, "can_chat": who.CanChat()}
		if who.Suspended {
			me["suspended"] = true
			me["suspended_message"] = who.SuspendedMsg
		}
		out["me"] = me
		if who.CanChat() {
			out["unread"] = s.unread(who)
		}
	}
	ok(w, out)
}

func (s *Server) unread(who *Who) int {
	if who.Role == "superadmin" {
		n := 0
		for _, c := range s.store.Convs() {
			n += c.UnreadSupport
		}
		return n
	}
	return s.store.Conv(who.Username).UnreadAdmin
}

func (s *Server) chatter(w http.ResponseWriter, r *http.Request) *Who {
	who := s.who(r)
	if who == nil {
		fail(w, http.StatusUnauthorized, "Sign in first")
		return nil
	}
	if !who.CanChat() {
		fail(w, http.StatusForbidden, "Chat isn't available for this account")
		return nil
	}
	return who
}

// convFor: an admin only ever sees their own conversation; the superadmin
// names which one.
func (s *Server) convFor(w http.ResponseWriter, who *Who, with string) (string, bool) {
	if who.Role != "superadmin" {
		return who.Username, true
	}
	acc, found := s.accounts.get(with)
	if !found || acc.Role != "admin" || acc.WhiteLabel {
		fail(w, 404, "No such admin")
		return "", false
	}
	return with, true
}

func (s *Server) chatAdmins(w http.ResponseWriter, r *http.Request) {
	who := s.chatter(w, r)
	if who == nil {
		return
	}
	if who.Role != "superadmin" {
		fail(w, 403, "Forbidden")
		return
	}
	names := []string{}
	for _, a := range s.accounts.list() {
		if a.Role == "admin" && !a.WhiteLabel {
			names = append(names, a.Username)
		}
	}
	ok(w, names)
}

func (s *Server) conversations(w http.ResponseWriter, r *http.Request) {
	who := s.chatter(w, r)
	if who == nil {
		return
	}
	if who.Role != "superadmin" {
		ok(w, []Conv{s.store.Conv(who.Username)})
		return
	}
	ok(w, s.store.Convs())
}

func (s *Server) messages(w http.ResponseWriter, r *http.Request) {
	who := s.chatter(w, r)
	if who == nil {
		return
	}
	conv, good := s.convFor(w, who, r.URL.Query().Get("with"))
	if !good {
		return
	}
	before, _ := strconv.ParseUint(r.URL.Query().Get("before"), 10, 64)
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit <= 0 || limit > 100 {
		limit = 50
	}
	msgs, err := s.store.Messages(conv, before, limit)
	if err != nil {
		fail(w, 500, "Could not read messages")
		return
	}
	ok(w, map[string]any{"messages": msgs, "conversation": s.store.Conv(conv)})
}

const (
	maxText  = 4000
	maxImage = 8 << 20
	maxVoice = 8 << 20
)

var imageTypes = map[string]bool{"image/jpeg": true, "image/png": true, "image/webp": true, "image/gif": true}

// voiceType accepts what browsers record: Opus in WebM or Ogg (Chrome,
// Firefox, Android) and AAC in MP4 (Safari, iPhone).
func voiceType(declared string, data []byte) (string, bool) {
	sniffed := http.DetectContentType(data)
	base, _, _ := mime.ParseMediaType(declared)
	switch {
	case sniffed == "video/webm" || sniffed == "audio/webm":
		return "audio/webm", true
	case sniffed == "application/ogg" || sniffed == "audio/ogg":
		return "audio/ogg", true
	case sniffed == "video/mp4" || sniffed == "audio/mp4" ||
		(sniffed == "application/octet-stream" && (base == "audio/mp4" || base == "audio/aac")):
		return "audio/mp4", true
	}
	return "", false
}

// readUpload turns a posted message into a Message (without its ids).
func (s *Server) readUpload(w http.ResponseWriter, r *http.Request) (Message, bool) {
	r.Body = http.MaxBytesReader(w, r.Body, maxImage+maxVoice+(1<<20))
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		fail(w, 400, "The message is too large or malformed")
		return Message{}, false
	}
	m := Message{Kind: r.FormValue("kind")}
	switch m.Kind {
	case "text":
		m.Text = strings.TrimSpace(r.FormValue("text"))
		if m.Text == "" || !utf8.ValidString(m.Text) || utf8.RuneCountInString(m.Text) > maxText {
			fail(w, 400, "Write a message of up to 4000 characters")
			return m, false
		}
	case "image", "voice":
		f, hdr, err := r.FormFile("file")
		if err != nil {
			fail(w, 400, "No file")
			return m, false
		}
		defer f.Close()
		limit := int64(maxImage)
		if m.Kind == "voice" {
			limit = maxVoice
		}
		data, err := io.ReadAll(io.LimitReader(f, limit+1))
		if err != nil || int64(len(data)) > limit || len(data) == 0 {
			fail(w, 400, "The file is too large")
			return m, false
		}
		if m.Kind == "image" {
			m.Mime = http.DetectContentType(data)
			if !imageTypes[m.Mime] {
				fail(w, 400, "Only JPEG, PNG, WebP or GIF pictures")
				return m, false
			}
		} else {
			mt, good := voiceType(hdr.Header.Get("Content-Type"), data)
			if !good {
				fail(w, 400, "This voice format isn't supported")
				return m, false
			}
			m.Mime = mt
			m.Duration, _ = strconv.ParseFloat(r.FormValue("duration"), 64)
			if m.Duration < 0 || m.Duration > 900 {
				m.Duration = 0
			}
		}
		m.Text = strings.TrimSpace(r.FormValue("text"))
		if utf8.RuneCountInString(m.Text) > maxText {
			m.Text = string([]rune(m.Text)[:maxText])
		}
		id, err := s.store.SaveMedia(data)
		if err != nil {
			fail(w, 500, "Could not save the file")
			return m, false
		}
		m.Media, m.Size = id, int64(len(data))
	default:
		fail(w, 400, "Unknown message kind")
		return m, false
	}
	return m, true
}

func (s *Server) send(w http.ResponseWriter, r *http.Request) {
	who := s.chatter(w, r)
	if who == nil {
		return
	}
	if !s.limiter.allow("send:"+who.Username, 40) {
		fail(w, http.StatusTooManyRequests, "Too many messages. Wait a moment.")
		return
	}
	m, good := s.readUpload(w, r)
	if !good {
		return
	}
	conv, good := s.convFor(w, who, r.FormValue("with"))
	if !good {
		return
	}
	m.Conv, m.Sender = conv, who.Username
	m.From = "admin"
	if who.Role == "superadmin" {
		m.From = "support"
	}
	saved, c, err := s.store.Add(m)
	if err != nil {
		fail(w, 500, "Could not save the message")
		return
	}
	s.hub.publish(conv, map[string]any{"type": "message", "message": saved, "conversation": c})
	ok(w, saved)
}

// broadcast: the superadmin writes once to every admin of ours.
func (s *Server) broadcast(w http.ResponseWriter, r *http.Request) {
	who := s.chatter(w, r)
	if who == nil {
		return
	}
	if who.Role != "superadmin" {
		fail(w, 403, "Forbidden")
		return
	}
	m, good := s.readUpload(w, r)
	if !good {
		return
	}
	m.From, m.Sender, m.Broadcast = "support", who.Username, true
	n := 0
	for _, a := range s.accounts.list() {
		if a.Role != "admin" || a.WhiteLabel {
			continue
		}
		one := m
		one.Conv = a.Username
		saved, c, err := s.store.Add(one)
		if err != nil {
			continue
		}
		s.hub.publish(a.Username, map[string]any{"type": "message", "message": saved, "conversation": c})
		n++
	}
	ok(w, map[string]any{"sent": n})
}

func (s *Server) read(w http.ResponseWriter, r *http.Request) {
	who := s.chatter(w, r)
	if who == nil {
		return
	}
	conv, good := s.convFor(w, who, r.URL.Query().Get("with"))
	if !good {
		return
	}
	side := "admin"
	if who.Role == "superadmin" {
		side = "support"
	}
	c, changed, err := s.store.MarkRead(conv, side)
	if err != nil {
		fail(w, 500, "Could not update")
		return
	}
	if changed {
		s.hub.publish(conv, map[string]any{"type": "read", "conversation": c})
	}
	ok(w, c)
}

func (s *Server) media(w http.ResponseWriter, r *http.Request) {
	who := s.chatter(w, r)
	if who == nil {
		return
	}
	id := r.PathValue("id")
	conv := s.store.MediaConv(id)
	if conv == "" || (who.Role != "superadmin" && conv != who.Username) {
		fail(w, 404, "Not found")
		return
	}
	data, err := s.store.ReadMedia(id)
	if err != nil {
		fail(w, 404, "Not found")
		return
	}
	ct := http.DetectContentType(data)
	if strings.HasPrefix(ct, "video/") {
		ct = "audio/" + strings.TrimPrefix(ct, "video/")
	}
	w.Header().Set("Content-Type", ct)
	w.Header().Set("Cache-Control", "private, max-age=86400")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
}

// ------------------------------------------------------------------ live

// Hub tells open chat pages about new messages the moment they arrive: the
// admin the conversation belongs to, and the superadmin.
type Hub struct {
	mu      sync.Mutex
	clients map[*client]struct{}
}

type client struct {
	who  *Who
	send chan []byte
}

func newHub() *Hub { return &Hub{clients: map[*client]struct{}{}} }

func (h *Hub) publish(conv string, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		return
	}
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		if c.who.Role == "superadmin" || c.who.Username == conv {
			select {
			case c.send <- b:
			default: // a page that can't keep up reloads what it missed
			}
		}
	}
}

func (s *Server) ws(w http.ResponseWriter, r *http.Request) {
	who := s.chatter(w, r)
	if who == nil {
		return
	}
	conn, err := websocket.Accept(w, r, nil)
	if err != nil {
		return
	}
	c := &client{who: who, send: make(chan []byte, 32)}
	s.hub.mu.Lock()
	s.hub.clients[c] = struct{}{}
	s.hub.mu.Unlock()
	defer func() {
		s.hub.mu.Lock()
		delete(s.hub.clients, c)
		s.hub.mu.Unlock()
		_ = conn.CloseNow()
	}()

	ctx := conn.CloseRead(r.Context())
	ping := time.NewTicker(25 * time.Second)
	defer ping.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case b := <-c.send:
			wctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := conn.Write(wctx, websocket.MessageText, b)
			cancel()
			if err != nil {
				return
			}
		case <-ping.C:
			pctx, cancel := context.WithTimeout(ctx, 10*time.Second)
			err := conn.Ping(pctx)
			cancel()
			if err != nil {
				return
			}
		}
	}
}

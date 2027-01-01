package main

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"
)

// Who is asking, from the panel's own token: the edge shares the panel's
// signing key (it comes with the accounts), so a token from either one is
// good on both.
type Who struct {
	Username   string
	Role       string // "admin" or "superadmin"
	WhiteLabel bool
	// Suspended: the panel locks this admin out (an unpaid invoice). With no
	// bot or Telegram in an outage, the chat is their one way to reach us, so
	// they keep it, and only it.
	Suspended    bool
	SuspendedMsg string
}

// CanChat: every admin of ours and the superadmin; a white-label panel's
// admin doesn't know we exist.
func (w *Who) CanChat() bool {
	return w != nil && (w.Role == "superadmin" || (w.Role == "admin" && !w.WhiteLabel))
}

func tokenFrom(r *http.Request) string {
	if h := r.Header.Get("Authorization"); strings.HasPrefix(h, "Bearer ") {
		return strings.TrimPrefix(h, "Bearer ")
	}
	if c, err := r.Cookie("access_token"); err == nil {
		return c.Value
	}
	return ""
}

func (s *Server) who(r *http.Request) *Who {
	raw := tokenFrom(r)
	secret := s.accounts.secret()
	if raw == "" || len(secret) == 0 {
		return nil
	}
	claims := jwt.MapClaims{}
	tok, err := jwt.ParseWithClaims(raw, claims, func(t *jwt.Token) (any, error) { return secret, nil },
		jwt.WithValidMethods([]string{"HS256"}), jwt.WithExpirationRequired())
	if err != nil || !tok.Valid {
		return nil
	}
	sub, _ := claims["sub"].(string)
	role, _ := claims["role"].(string)
	acc, ok := s.accounts.get(sub)
	if sub == "" || !ok || acc.Role != role {
		return nil
	}
	// A lock takes effect here as it does in the panel, open session or not:
	// a locked admin keeps only the chat, and a locked white-label admin
	// (who has no chat) nothing.
	if acc.SuspendedReason != "" && (acc.Role != "admin" || acc.WhiteLabel) {
		return nil
	}
	return &Who{Username: sub, Role: role, WhiteLabel: acc.WhiteLabel,
		Suspended: acc.SuspendedReason != "", SuspendedMsg: acc.SuspendedMsg}
}

func (s *Server) issueToken(acc Account) (string, error) {
	claims := jwt.MapClaims{
		"sub":   acc.Username,
		"role":  acc.Role,
		"panel": acc.Panel,
		"exp":   time.Now().Add(s.accounts.expires()).Unix(),
	}
	if acc.Role == "admin" {
		claims["white_label"] = acc.WhiteLabel
	}
	if acc.SuspendedReason != "" {
		// Tells the panel's pages to go straight to the chat. The panel itself
		// refuses a locked admin whatever the token says.
		claims["chat_only"] = true
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(s.accounts.secret())
}

var (
	dummyOnce sync.Once
	dummyHash []byte
)

// burn spends as long as a real password check, so a wrong username can't
// be told from a wrong password by the time it takes.
func burn(password string) {
	dummyOnce.Do(func() { dummyHash, _ = bcrypt.GenerateFromPassword([]byte("nexra-edge"), 12) })
	_ = bcrypt.CompareHashAndPassword(dummyHash, []byte(password))
}

func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// limiter: at most n events per key a minute.
type limiter struct {
	mu sync.Mutex
	m  map[string]*window
}

type window struct {
	start time.Time
	n     int
}

func newLimiter() *limiter { return &limiter{m: map[string]*window{}} }

func (l *limiter) allow(key string, n int) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := time.Now()
	w, ok := l.m[key]
	if !ok || now.Sub(w.start) > time.Minute {
		if len(l.m) > 10000 {
			l.m = map[string]*window{}
		}
		l.m[key] = &window{start: now, n: 1}
		return true
	}
	w.n++
	return w.n <= n
}

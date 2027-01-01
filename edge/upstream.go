package main

import (
	"archive/tar"
	"compress/gzip"
	"context"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"golang.org/x/crypto/bcrypt"
)

// Upstream is the panel abroad, reached through the tunnel.
type Upstream struct {
	cfg    Config
	base   *url.URL
	client *http.Client
	proxy  *httputil.ReverseProxy
	up     atomic.Bool
	fails  int
}

func newUpstream(cfg Config) *Upstream {
	base, err := url.Parse(cfg.Upstream)
	if err != nil {
		log.Fatalf("EDGE_UPSTREAM: %v", err)
	}
	transport := &http.Transport{
		DialContext:           (&net.Dialer{Timeout: 6 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		TLSClientConfig:       &tls.Config{ServerName: cfg.UpstreamSNI, InsecureSkipVerify: cfg.Insecure},
		ForceAttemptHTTP2:     true,
		MaxIdleConns:          64,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   8 * time.Second,
		ResponseHeaderTimeout: 60 * time.Second,
	}
	u := &Upstream{cfg: cfg, base: base, client: &http.Client{Transport: transport, Timeout: 90 * time.Second}}
	u.up.Store(true) // until the first check says otherwise
	u.proxy = &httputil.ReverseProxy{
		Rewrite: func(pr *httputil.ProxyRequest) {
			pr.SetURL(base)
			pr.SetXForwarded()
			// The panel's own host name, as the browser asked for it.
			pr.Out.Host = pr.In.Host
			if cfg.UpstreamSNI != "" {
				pr.Out.Host = cfg.UpstreamSNI
			}
		},
		Transport:     transport,
		FlushInterval: -1,
		ErrorHandler: func(w http.ResponseWriter, r *http.Request, err error) {
			log.Printf("upstream %s %s: %v", r.Method, r.URL.Path, err)
			u.markFailure()
			writeJSON(w, http.StatusBadGateway, map[string]any{
				"success": false, "message": "The panel can't be reached right now. Use the chat.",
			})
		},
	}
	return u
}

func (u *Upstream) Up() bool { return u.up.Load() }

func (u *Upstream) markFailure() {
	u.up.Store(false)
}

func (u *Upstream) syncURL(part string) string {
	return fmt.Sprintf("%s/%s/edge/sync/%s", u.cfg.Upstream, u.cfg.URLPath, part)
}

func (u *Upstream) get(ctx context.Context, part string, hdr map[string]string) (*http.Response, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, u.syncURL(part), nil)
	if err != nil {
		return nil, err
	}
	req.Host = u.cfg.UpstreamSNI
	req.Header.Set("X-Edge-Secret", u.cfg.SyncSecret)
	for k, v := range hdr {
		req.Header.Set(k, v)
	}
	return u.client.Do(req)
}

// watch checks the panel every 10 seconds; two failures in a row mark it
// down, one success marks it up again.
func (u *Upstream) watch(ctx context.Context) {
	check := func() {
		cctx, cancel := context.WithTimeout(ctx, 7*time.Second)
		defer cancel()
		resp, err := u.get(cctx, "ping", nil)
		ok := err == nil && resp.StatusCode == http.StatusOK
		if resp != nil {
			_, _ = io.Copy(io.Discard, resp.Body)
			_ = resp.Body.Close()
		}
		was := u.up.Load()
		if ok {
			u.fails = 0
			u.up.Store(true)
		} else {
			u.fails++
			if u.fails >= 2 {
				u.up.Store(false)
			}
		}
		if now := u.up.Load(); now != was {
			log.Printf("panel is %s", map[bool]string{true: "reachable", false: "UNREACHABLE"}[now])
		}
	}
	check()
	t := time.NewTicker(10 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			check()
		}
	}
}

// ---------------------------------------------------------------- accounts

// Account is an admin as the panel knows them, so they can sign in here
// while the panel is out of reach.
type Account struct {
	Username        string `json:"username"`
	Hash            string `json:"hash"`
	Role            string `json:"role"`
	Panel           string `json:"panel"`
	WhiteLabel      bool   `json:"white_label"`
	Active          bool   `json:"active"`
	SuspendedReason string `json:"suspended_reason,omitempty"`
	SuspendedMsg    string `json:"suspended_message,omitempty"`
}

type accountsFile struct {
	JWTSecret  string    `json:"jwt_secret"`
	JWTExpires int       `json:"jwt_expires"`
	Accounts   []Account `json:"accounts"`
	SyncedAt   time.Time `json:"synced_at"`
}

type Accounts struct {
	path string
	mu   sync.RWMutex
	data accountsFile
	by   map[string]Account
}

func newAccounts(dir string) *Accounts {
	a := &Accounts{path: filepath.Join(dir, "accounts.json"), by: map[string]Account{}}
	if b, err := os.ReadFile(a.path); err == nil {
		var f accountsFile
		if json.Unmarshal(b, &f) == nil {
			a.set(f)
		}
	}
	return a
}

func (a *Accounts) set(f accountsFile) {
	by := make(map[string]Account, len(f.Accounts))
	for _, acc := range f.Accounts {
		by[acc.Username] = acc
	}
	a.mu.Lock()
	a.data, a.by = f, by
	a.mu.Unlock()
}

func (a *Accounts) secret() []byte {
	a.mu.RLock()
	defer a.mu.RUnlock()
	return []byte(a.data.JWTSecret)
}

func (a *Accounts) expires() time.Duration {
	a.mu.RLock()
	defer a.mu.RUnlock()
	if a.data.JWTExpires <= 0 {
		return 24 * time.Hour
	}
	return time.Duration(a.data.JWTExpires) * time.Second
}

func (a *Accounts) get(username string) (Account, bool) {
	a.mu.RLock()
	defer a.mu.RUnlock()
	acc, ok := a.by[username]
	return acc, ok
}

func (a *Accounts) list() []Account {
	a.mu.RLock()
	defer a.mu.RUnlock()
	return append([]Account(nil), a.data.Accounts...)
}

func (a *Accounts) ready() bool {
	a.mu.RLock()
	defer a.mu.RUnlock()
	return a.data.JWTSecret != ""
}

func (a *Accounts) check(username, password string) (Account, bool) {
	acc, ok := a.get(username)
	if !ok || acc.Hash == "" {
		burn(password)
		return Account{}, false
	}
	if bcrypt.CompareHashAndPassword([]byte(acc.Hash), []byte(password)) != nil {
		return Account{}, false
	}
	return acc, true
}

func (a *Accounts) sync(ctx context.Context, u *Upstream) error {
	resp, err := u.get(ctx, "accounts", nil)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("accounts: HTTP %d", resp.StatusCode)
	}
	var f accountsFile
	if err := json.NewDecoder(io.LimitReader(resp.Body, 32<<20)).Decode(&f); err != nil {
		return err
	}
	if f.JWTSecret == "" {
		return fmt.Errorf("accounts: no jwt secret")
	}
	f.SyncedAt = time.Now().UTC()
	b, _ := json.Marshal(f)
	if err := writeFileAtomic(a.path, b, 0o600); err != nil {
		return err
	}
	a.set(f)
	return nil
}

// ---------------------------------------------------------------- bundle

// Bundle is the panel's built frontend, kept here to serve while the panel
// is out of reach.
type Bundle struct {
	dir  string
	mu   sync.RWMutex
	etag string
}

func newBundle(dir string) *Bundle {
	b := &Bundle{dir: filepath.Join(dir, "bundle")}
	if e, err := os.ReadFile(filepath.Join(dir, "bundle.etag")); err == nil {
		b.etag = strings.TrimSpace(string(e))
	}
	return b
}

func (b *Bundle) root() string {
	b.mu.RLock()
	defer b.mu.RUnlock()
	return b.dir
}

func (b *Bundle) has() bool {
	_, err := os.Stat(filepath.Join(b.root(), "index.html"))
	return err == nil
}

func (b *Bundle) sync(ctx context.Context, u *Upstream) error {
	b.mu.RLock()
	etag := b.etag
	b.mu.RUnlock()
	hdr := map[string]string{}
	if etag != "" && b.has() {
		hdr["If-None-Match"] = etag
	}
	resp, err := u.get(ctx, "bundle", hdr)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNotModified {
		return nil
	}
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("bundle: HTTP %d", resp.StatusCode)
	}
	parent := filepath.Dir(b.dir)
	tmp, err := os.MkdirTemp(parent, "bundle-new-")
	if err != nil {
		return err
	}
	if err := untarGz(io.LimitReader(resp.Body, 200<<20), tmp); err != nil {
		_ = os.RemoveAll(tmp)
		return err
	}
	if _, err := os.Stat(filepath.Join(tmp, "index.html")); err != nil {
		_ = os.RemoveAll(tmp)
		return fmt.Errorf("bundle: no index.html")
	}
	b.mu.Lock()
	old := b.dir + ".old"
	_ = os.RemoveAll(old)
	_ = os.Rename(b.dir, old)
	err = os.Rename(tmp, b.dir)
	if err == nil {
		b.etag = resp.Header.Get("ETag")
		_ = os.WriteFile(filepath.Join(parent, "bundle.etag"), []byte(b.etag), 0o600)
	}
	b.mu.Unlock()
	_ = os.RemoveAll(old)
	if err == nil {
		log.Printf("panel pages updated (%s)", b.etag)
	}
	return err
}

func untarGz(r io.Reader, dst string) error {
	gz, err := gzip.NewReader(r)
	if err != nil {
		return err
	}
	tr := tar.NewReader(gz)
	for {
		h, err := tr.Next()
		if err == io.EOF {
			return nil
		}
		if err != nil {
			return err
		}
		name := filepath.Clean(h.Name)
		if name == "." || strings.HasPrefix(name, "..") || filepath.IsAbs(name) {
			continue
		}
		target := filepath.Join(dst, name)
		switch h.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
		case tar.TypeReg:
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return err
			}
			f, err := os.OpenFile(target, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o644)
			if err != nil {
				return err
			}
			if _, err := io.Copy(f, io.LimitReader(tr, 50<<20)); err != nil {
				_ = f.Close()
				return err
			}
			_ = f.Close()
		}
	}
}

// syncLoop keeps the accounts (every minute) and the pages (every five) in
// step with the panel while it can be reached, and tries every ten seconds
// until it has both.
func syncLoop(ctx context.Context, u *Upstream, a *Accounts, b *Bundle) {
	n := 0
	t := time.NewTicker(10 * time.Second)
	defer t.Stop()
	for {
		if u.Up() || n == 0 {
			cctx, cancel := context.WithTimeout(ctx, 60*time.Second)
			if n%6 == 0 || !a.ready() {
				if err := a.sync(cctx, u); err != nil {
					log.Printf("account sync: %v", err)
				}
			}
			if n%30 == 0 || !b.has() {
				if err := b.sync(cctx, u); err != nil {
					log.Printf("page sync: %v", err)
				}
			}
			cancel()
		}
		n++
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
	}
}

func writeFileAtomic(path string, data []byte, perm os.FileMode) error {
	tmp := path + ".tmp"
	if err := os.WriteFile(tmp, data, perm); err != nil {
		return err
	}
	return os.Rename(tmp, path)
}

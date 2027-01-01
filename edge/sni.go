package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"errors"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"time"
)

// SNIRouter owns the listening port. Each connection's TLS ClientHello is
// read (and kept) to see which name it asks for: one of the panel's domains
// is answered here, anything else (another domain, no TLS at all) is passed
// on byte for byte to Passthrough, so whatever listened on the port before
// keeps working behind it.
type SNIRouter struct {
	cfg       Config
	tlsConfig *tls.Config
	handler   http.Handler
}

func (r *SNIRouter) ours(name string) bool {
	name = strings.ToLower(strings.TrimSuffix(name, "."))
	for _, d := range r.cfg.Domains {
		if name == d {
			return true
		}
	}
	return false
}

func (r *SNIRouter) Serve(ctx context.Context) error {
	ln, err := net.Listen("tcp", r.cfg.Listen)
	if err != nil {
		return err
	}
	log.Printf("listening on %s for %s; everything else to %q", r.cfg.Listen,
		strings.Join(r.cfg.Domains, ","), r.cfg.Passthrough)

	local := newChanListener(ln.Addr())
	tlsCfg := r.tlsConfig.Clone()
	tlsCfg.MinVersion = tls.VersionTLS12
	for _, p := range []string{"h2", "http/1.1"} {
		if !slices.Contains(tlsCfg.NextProtos, p) {
			tlsCfg.NextProtos = append(tlsCfg.NextProtos, p)
		}
	}
	hs := &http.Server{
		Handler:           r.handler,
		ReadHeaderTimeout: 20 * time.Second,
		IdleTimeout:       120 * time.Second,
		ErrorLog:          log.New(io.Discard, "", 0),
	}
	go func() { _ = hs.Serve(tls.NewListener(local, tlsCfg)) }()
	go func() {
		<-ctx.Done()
		_ = ln.Close()
		_ = hs.Close()
	}()

	for {
		conn, err := ln.Accept()
		if err != nil {
			if ctx.Err() != nil {
				return nil
			}
			var ne net.Error
			if errors.As(err, &ne) && ne.Timeout() {
				time.Sleep(50 * time.Millisecond)
				continue
			}
			return err
		}
		go r.route(conn, local)
	}
}

func (r *SNIRouter) route(conn net.Conn, local *chanListener) {
	_ = conn.SetReadDeadline(time.Now().Add(8 * time.Second))
	var peeked bytes.Buffer
	hello := readClientHello(io.TeeReader(conn, &peeked))
	_ = conn.SetReadDeadline(time.Time{})

	if hello != nil && r.ours(hello.ServerName) {
		local.push(&prefixConn{Conn: conn, r: io.MultiReader(&peeked, conn)})
		return
	}
	if r.cfg.Passthrough == "" {
		_ = conn.Close()
		return
	}
	dst, err := net.DialTimeout("tcp", r.cfg.Passthrough, 5*time.Second)
	if err != nil {
		_ = conn.Close()
		return
	}
	if _, err := dst.Write(peeked.Bytes()); err != nil {
		_ = conn.Close()
		_ = dst.Close()
		return
	}
	pipe(conn, dst)
}

// pipe copies both ways between two TCP connections (the kernel splices them
// on Linux) and closes both once either side is done.
func pipe(a, b net.Conn) {
	var once sync.Once
	closeBoth := func() { _ = a.Close(); _ = b.Close() }
	go func() { _, _ = io.Copy(a, b); once.Do(closeBoth) }()
	_, _ = io.Copy(b, a)
	once.Do(closeBoth)
}

// readClientHello runs just enough of a TLS handshake to see the ClientHello;
// nil when the connection isn't TLS (or says nothing in time).
func readClientHello(r io.Reader) *tls.ClientHelloInfo {
	var hello *tls.ClientHelloInfo
	_ = tls.Server(readOnlyConn{r: r}, &tls.Config{
		GetConfigForClient: func(h *tls.ClientHelloInfo) (*tls.Config, error) {
			c := *h
			hello = &c
			return nil, errors.New("peeked")
		},
	}).Handshake()
	return hello
}

type readOnlyConn struct{ r io.Reader }

func (c readOnlyConn) Read(p []byte) (int, error)     { return c.r.Read(p) }
func (readOnlyConn) Write(p []byte) (int, error)      { return 0, io.ErrClosedPipe }
func (readOnlyConn) Close() error                     { return nil }
func (readOnlyConn) LocalAddr() net.Addr              { return nil }
func (readOnlyConn) RemoteAddr() net.Addr             { return nil }
func (readOnlyConn) SetDeadline(time.Time) error      { return nil }
func (readOnlyConn) SetReadDeadline(time.Time) error  { return nil }
func (readOnlyConn) SetWriteDeadline(time.Time) error { return nil }

// prefixConn replays the bytes already read before reading on.
type prefixConn struct {
	net.Conn
	r io.Reader
}

func (c *prefixConn) Read(p []byte) (int, error) { return c.r.Read(p) }

// chanListener hands the connections meant for us to the TLS server.
type chanListener struct {
	addr   net.Addr
	ch     chan net.Conn
	closed chan struct{}
	once   sync.Once
}

func newChanListener(addr net.Addr) *chanListener {
	return &chanListener{addr: addr, ch: make(chan net.Conn, 64), closed: make(chan struct{})}
}

func (l *chanListener) push(c net.Conn) {
	select {
	case l.ch <- c:
	case <-l.closed:
		_ = c.Close()
	}
}

func (l *chanListener) Accept() (net.Conn, error) {
	select {
	case c := <-l.ch:
		return c, nil
	case <-l.closed:
		return nil, net.ErrClosed
	}
}

func (l *chanListener) Close() error {
	l.once.Do(func() { close(l.closed) })
	return nil
}

func (l *chanListener) Addr() net.Addr { return l.addr }

// certReloader picks up a renewed certificate without a restart.
type certReloader struct {
	certFile, keyFile string
	mu                sync.RWMutex
	cert              *tls.Certificate
	mod               time.Time
}

func newCertReloader(certFile, keyFile string) (*certReloader, error) {
	c := &certReloader{certFile: certFile, keyFile: keyFile}
	return c, c.load()
}

func (c *certReloader) load() error {
	st, err := os.Stat(c.certFile)
	if err != nil {
		return err
	}
	cert, err := tls.LoadX509KeyPair(c.certFile, c.keyFile)
	if err != nil {
		return err
	}
	c.mu.Lock()
	c.cert, c.mod = &cert, st.ModTime()
	c.mu.Unlock()
	return nil
}

func (c *certReloader) get(*tls.ClientHelloInfo) (*tls.Certificate, error) {
	c.mu.RLock()
	defer c.mu.RUnlock()
	return c.cert, nil
}

func (c *certReloader) watch(ctx context.Context) {
	t := time.NewTicker(time.Minute)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			st, err := os.Stat(c.certFile)
			c.mu.RLock()
			changed := err == nil && !st.ModTime().Equal(c.mod)
			c.mu.RUnlock()
			if changed {
				if err := c.load(); err != nil {
					log.Printf("certificate reload failed: %v", err)
				} else {
					log.Print("certificate reloaded")
				}
			}
		}
	}
}

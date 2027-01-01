// Nexra edge: runs on a server inside Iran, in front of the Nexra panel, on
// the panel's own domain and port.
//
// While the panel abroad can be reached (through the tunnel), every request
// is passed on to it as before. When it can't, the edge serves the panel's
// pages itself from a copy it keeps, lets admins sign in with the accounts it
// keeps in step with the panel, and in both cases runs a chat between the
// admins and the superadmin: text, pictures and voice messages, kept
// encrypted on disk.
//
// One process, one binary, no other service: on :443 it reads which domain a
// TLS connection asks for, answers the panel's domains itself, and passes
// every other connection untouched to the tunnel that used to listen there.
package main

import (
	"context"
	"crypto/tls"
	"path/filepath"

	"golang.org/x/crypto/acme/autocert"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"
)

type Config struct {
	Listen      string   // ":443"
	Domains     []string // SNI names answered here; the rest goes to Passthrough
	Passthrough string   // "127.0.0.1:10443": where every other connection goes
	CertFile    string
	KeyFile     string
	URLPath     string // the panel's URLPATH, "dashboard" by default
	Upstream    string // "https://127.0.0.1:10443": how the panel abroad is reached
	UpstreamSNI string // TLS name and Host for the upstream; the first domain by default
	Insecure    bool   // don't check the upstream's certificate
	SyncSecret  string // the panel's EDGE_SYNC_SECRET
	DataDir     string
	HTTPListen  string // optional plain-HTTP listener, e.g. "127.0.0.1:8088" for testing
}

func env(key, def string) string {
	if v := strings.TrimSpace(os.Getenv(key)); v != "" {
		return v
	}
	return def
}

func loadConfig() Config {
	c := Config{
		Listen:      env("EDGE_LISTEN", ":443"),
		Passthrough: env("EDGE_PASSTHROUGH", ""),
		CertFile:    env("EDGE_CERT", ""),
		KeyFile:     env("EDGE_KEY", ""),
		URLPath:     strings.Trim(env("EDGE_URLPATH", "dashboard"), "/"),
		Upstream:    strings.TrimRight(env("EDGE_UPSTREAM", ""), "/"),
		UpstreamSNI: env("EDGE_UPSTREAM_SNI", ""),
		Insecure:    env("EDGE_UPSTREAM_INSECURE", "0") == "1",
		SyncSecret:  env("EDGE_SYNC_SECRET", ""),
		DataDir:     env("EDGE_DATA", "/var/lib/nexra-edge"),
		HTTPListen:  env("EDGE_HTTP_LISTEN", ""),
	}
	for _, d := range strings.Split(env("EDGE_DOMAINS", ""), ",") {
		if d = strings.ToLower(strings.TrimSpace(d)); d != "" {
			c.Domains = append(c.Domains, d)
		}
	}
	if c.UpstreamSNI == "" && len(c.Domains) > 0 {
		c.UpstreamSNI = c.Domains[0]
	}
	return c
}

func main() {
	log.SetFlags(log.LstdFlags | log.Lmsgprefix)
	log.SetPrefix("edge: ")
	cfg := loadConfig()
	if cfg.Upstream == "" || cfg.SyncSecret == "" {
		log.Fatal("EDGE_UPSTREAM and EDGE_SYNC_SECRET are required")
	}
	if err := os.MkdirAll(cfg.DataDir, 0o700); err != nil {
		log.Fatal(err)
	}

	key, err := loadOrCreateKey(cfg.DataDir)
	if err != nil {
		log.Fatal(err)
	}
	store, err := openStore(cfg.DataDir, key)
	if err != nil {
		log.Fatal(err)
	}
	defer store.Close()

	up := newUpstream(cfg)
	accounts := newAccounts(cfg.DataDir)
	bundle := newBundle(cfg.DataDir)
	hub := newHub()
	srv := &Server{cfg: cfg, up: up, accounts: accounts, bundle: bundle, store: store, hub: hub,
		limiter: newLimiter()}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	go up.watch(ctx)
	go syncLoop(ctx, up, accounts, bundle)

	handler := srv.routes()
	if cfg.HTTPListen != "" {
		go func() {
			log.Printf("plain HTTP on %s", cfg.HTTPListen)
			hs := &http.Server{Addr: cfg.HTTPListen, Handler: handler, ReadHeaderTimeout: 15 * time.Second}
			if err := hs.ListenAndServe(); err != nil && err != http.ErrServerClosed {
				log.Fatal(err)
			}
		}()
	}
	if cfg.Listen != "off" && len(cfg.Domains) > 0 {
		router := &SNIRouter{cfg: cfg, handler: handler}
		if cfg.CertFile != "" && cfg.KeyFile != "" {
			certs, err := newCertReloader(cfg.CertFile, cfg.KeyFile)
			if err != nil {
				log.Fatal(err)
			}
			go certs.watch(ctx)
			router.tlsConfig = &tls.Config{GetCertificate: certs.get}
		} else {
			// No certificate given: get one from Let's Encrypt and renew it
			// ourselves (TLS-ALPN on this same port, so nothing else is
			// needed). It is kept on disk, so a shutdown only stops renewals;
			// the certificate in hand lasts up to 90 days.
			m := &autocert.Manager{
				Prompt:     autocert.AcceptTOS,
				HostPolicy: autocert.HostWhitelist(cfg.Domains...),
				Cache:      autocert.DirCache(filepath.Join(cfg.DataDir, "acme")),
				Email:      env("EDGE_ACME_EMAIL", ""),
			}
			router.tlsConfig = m.TLSConfig()
			log.Print("certificate: automatic (Let's Encrypt)")
		}
		go func() {
			if err := router.Serve(ctx); err != nil {
				log.Fatal(err)
			}
		}()
	} else if cfg.HTTPListen == "" {
		log.Fatal("set EDGE_DOMAINS (or EDGE_HTTP_LISTEN for testing)")
	}
	<-ctx.Done()
	log.Print("stopping")
}

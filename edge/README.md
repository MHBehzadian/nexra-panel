# Nexra edge

A small service for a server inside Iran that sits in front of the panel on
the panel's own domain and port, so admins can still sign in and reach support
when the connection abroad is cut.

- **While the panel can be reached** every request is passed on to it, as
  before. Signing in goes through the panel too.
- **While it can't**, the edge serves the panel's pages from a copy it keeps
  (refreshed every five minutes) and signs admins in with the accounts it
  keeps in step with the panel (every minute). The token it issues is the
  panel's own kind, signed with the panel's key, so it stays valid once the
  panel is back.
- **Either way** it runs a chat between each admin and the superadmin: text,
  pictures and voice messages, delivered live over a WebSocket. Everything is
  stored encrypted (AES-256-GCM) under `/var/lib/nexra-edge`. The superadmin
  sees every conversation and can write to all admins at once. White-label
  admins get no chat.
- **Port sharing**: on `:443` it reads the domain each TLS connection asks
  for. The panel's domains are answered here; every other connection (users'
  configs, connections without TLS) is passed on untouched to
  `EDGE_PASSTHROUGH`, where the tunnel that used to hold the port now listens.
- **Certificate**: automatic from Let's Encrypt (TLS-ALPN on the same port),
  kept on disk and renewed while the internet is up. You can set
  `EDGE_CERT`/`EDGE_KEY` to files instead.

## Setting it up

1. In the panel's `.env`, set `EDGE_SYNC_SECRET` to a long random value
   (`openssl rand -hex 24`) and restart the panel.
2. On the Iran server, run `edge/install.sh`. It asks for the domain, how to
   reach the panel from there, and the secret. It starts on
   `127.0.0.1:8088` only, for checks:
   `curl http://127.0.0.1:8088/dashboard/edge/status` should show
   `"ready":true`.
3. Move the tunnel's listener off `:443` (for example to `10443`, still
   going to the same place), set `EDGE_LISTEN=:443` and
   `EDGE_PASSTHROUGH=127.0.0.1:10443` in `/etc/nexra-edge.env`, and
   `systemctl restart nexra-edge`.
4. Point the panel's domain at this server.

Updating: run `edge/install.sh` again; it keeps the settings.

## Settings (`/etc/nexra-edge.env`)

| Name | Meaning |
|---|---|
| `EDGE_DOMAINS` | Domains answered here (comma-separated) |
| `EDGE_URLPATH` | The panel's `URLPATH` (`dashboard`) |
| `EDGE_UPSTREAM` | How to reach the panel from here, e.g. `https://127.0.0.1:10443` |
| `EDGE_UPSTREAM_SNI` | Name used for the panel's TLS and Host (the first domain) |
| `EDGE_SYNC_SECRET` | Same as the panel's `EDGE_SYNC_SECRET` |
| `EDGE_LISTEN` | `:443`, or `off` |
| `EDGE_PASSTHROUGH` | Where every other connection on the port goes |
| `EDGE_HTTP_LISTEN` | Optional plain-HTTP listener for local checks |
| `EDGE_CERT`, `EDGE_KEY` | Certificate files; empty = Let's Encrypt |
| `EDGE_DATA` | Data folder (`/var/lib/nexra-edge`) |

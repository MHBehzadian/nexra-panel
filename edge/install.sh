#!/usr/bin/env bash
# Installs or updates the Nexra edge on a server inside Iran.
#
#   curl -fsSL https://raw.githubusercontent.com/MHBehzadian/nexra-panel/claude/relaxed-fermi-he37n0/edge/install.sh -o /root/nexra-edge-install.sh
#   bash /root/nexra-edge-install.sh
#
# The first run asks for the settings and keeps them in /etc/nexra-edge.env;
# later runs only fetch the newest binary and restart the service. Nothing
# else on the server is touched: the edge does not take a port until its
# settings say so (EDGE_LISTEN=:443, set once the tunnel has moved off it).
set -euo pipefail

RELEASE="${EDGE_RELEASE:-edge-claude-relaxed-fermi-he37n0}"
REPO="MHBehzadian/nexra-panel"
BIN=/usr/local/bin/nexra-edge
ENV_FILE=/etc/nexra-edge.env
UNIT=/etc/systemd/system/nexra-edge.service

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run as root"
case "$(uname -m)" in
    x86_64) ARCH=amd64 ;;
    aarch64 | arm64) ARCH=arm64 ;;
    *) die "unsupported CPU: $(uname -m)" ;;
esac

say "Downloading nexra-edge ($RELEASE, $ARCH)"
URL="https://github.com/$REPO/releases/download/$RELEASE"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
curl -fL --retry 3 -o "$TMP/nexra-edge" "$URL/nexra-edge-linux-$ARCH"
curl -fsL --retry 3 -o "$TMP/sha256" "$URL/nexra-edge-linux-$ARCH.sha256"
(cd "$TMP" && echo "$(cut -d' ' -f1 sha256)  nexra-edge" | sha256sum -c --quiet) || die "checksum mismatch"
install -m 0755 "$TMP/nexra-edge" "$BIN.new"
mv -f "$BIN.new" "$BIN"

if [ ! -f "$ENV_FILE" ]; then
    say "First install: settings"
    ask() {  # $1 question  $2 default  -> answer (the default when left empty)
        local a
        read -r -p "$1${2:+ [$2]}: " a
        printf '%s' "${a:-$2}"
    }
    DOMAIN=$(ask "Panel domain (as admins open it)" "")
    URLPATH=$(ask "Panel URL path" "dashboard")
    UPSTREAM=$(ask "How to reach the panel from here" "https://127.0.0.1:10443")
    SECRET=$(ask "EDGE_SYNC_SECRET (the same value as in the panel's .env)" "")
    PASS=$(ask "Where other connections on the port go (none = nothing)" "127.0.0.1:10443")
    [ "$PASS" = none ] && PASS=""
    [ -n "$DOMAIN" ] || die "the panel domain is needed"
    [ -n "$SECRET" ] || die "EDGE_SYNC_SECRET is needed"
    umask 077
    cat > "$ENV_FILE" <<EOF
EDGE_DOMAINS=${DOMAIN}
EDGE_URLPATH=${URLPATH}
EDGE_UPSTREAM=${UPSTREAM}
EDGE_UPSTREAM_SNI=${DOMAIN}
EDGE_SYNC_SECRET=${SECRET}
EDGE_PASSTHROUGH=${PASS}
# "off" until the tunnel has moved off :443; then EDGE_LISTEN=:443.
EDGE_LISTEN=off
# For checks from this server: curl http://127.0.0.1:8088/<path>/edge/status
EDGE_HTTP_LISTEN=127.0.0.1:8088
EDGE_DATA=/var/lib/nexra-edge
# Leave EDGE_CERT/EDGE_KEY empty for an automatic Let's Encrypt certificate.
EDGE_CERT=
EDGE_KEY=
EOF
fi

cat > "$UNIT" <<'EOF'
[Unit]
Description=Nexra edge (panel sign-in and chat inside Iran)
After=network-online.target
Wants=network-online.target

[Service]
EnvironmentFile=/etc/nexra-edge.env
ExecStart=/usr/local/bin/nexra-edge
Restart=always
RestartSec=2
LimitNOFILE=1048576
# Keep it small next to the tunnels.
MemoryMax=400M
Nice=-2

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable nexra-edge >/dev/null 2>&1
systemctl restart nexra-edge
sleep 3
systemctl is-active --quiet nexra-edge || { journalctl -u nexra-edge -n 30 --no-pager; die "nexra-edge did not start"; }
say "nexra-edge is running"
journalctl -u nexra-edge -n 8 --no-pager

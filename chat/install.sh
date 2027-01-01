#!/usr/bin/env bash
# Installs or updates Nexra Chat.
#
#   curl -fsSL https://raw.githubusercontent.com/MHBehzadian/nexra-panel/claude/awesome-edison-nyt2ij/chat/install.sh -o /root/nexra-chat-install.sh
#   bash /root/nexra-chat-install.sh
#
# The first run asks for the address and the owner's username; later runs only
# fetch the newest binary and restart the service. The data stays as it is.
set -euo pipefail

REPO="MHBehzadian/nexra-panel"
# The release of main once this is merged there, until then of its own branch.
RELEASES="${CHAT_RELEASE:-chat-main chat-claude-awesome-edison-nyt2ij}"
BIN=/usr/local/bin/nexra-chat
ENV_FILE=/etc/nexra-chat.env
DATA=/var/lib/nexra-chat
UNIT=/etc/systemd/system/nexra-chat.service

say() { printf '\033[1;36m==>\033[0m %s\n' "$*"; }
die() { printf '\033[1;31mERROR:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run as root"
case "$(uname -m)" in
    x86_64) ARCH=amd64 ;;
    aarch64 | arm64) ARCH=arm64 ;;
    *) die "unsupported CPU: $(uname -m)" ;;
esac

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
FOUND=""
# The package holds the binaries: nothing is downloaded then.
LOCAL="$(cd "$(dirname "$0")" && pwd)/nexra-chat-linux-$ARCH"
if [ -f "$LOCAL" ] && [ -f "$LOCAL.sha256" ]; then
    say "Using $LOCAL"
    cp "$LOCAL" "$TMP/nexra-chat"
    cp "$LOCAL.sha256" "$TMP/sha256"
    FOUND=1
    RELEASES=""
fi
for RELEASE in $RELEASES; do
    URL="https://github.com/$REPO/releases/download/$RELEASE/nexra-chat-linux-$ARCH"
    curl -fsIL --retry 3 -o /dev/null "$URL" 2>/dev/null || continue # no such release
    say "Downloading nexra-chat ($RELEASE, $ARCH)"
    if curl -fL --retry 3 -o "$TMP/nexra-chat" "$URL" && curl -fsL --retry 3 -o "$TMP/sha256" "$URL.sha256"; then
        FOUND=1
        break
    fi
done
[ -n "$FOUND" ] || die "no release could be downloaded; is github.com reachable from this server?"
(cd "$TMP" && echo "$(cut -d' ' -f1 sha256)  nexra-chat" | sha256sum -c --quiet) || die "checksum mismatch"
install -m 0755 "$TMP/nexra-chat" "$BIN.new"
mv -f "$BIN.new" "$BIN"

id nexra-chat >/dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin nexra-chat
install -d -o nexra-chat -g nexra-chat -m 0700 "$DATA"

OWNER=""
if [ ! -f "$ENV_FILE" ]; then
    say "First install: settings"
    ask() { # $1 question  $2 default  -> answer (the default when left empty)
        local a
        read -r -p "$1${2:+ [$2]}: " a
        printf '%s' "${a:-$2}"
    }
    busy() { ss -Hltn "sport = :$1" 2>/dev/null | grep -q .; }
    DOMAIN=$(ask "Domain of the chat (empty: only on this server, behind your own Nginx or Caddy)" "")
    HEADER=""
    if [ -n "$DOMAIN" ]; then
        PORT=$(ask "HTTPS port" "443")
        if busy "$PORT"; then die "port $PORT is taken; free it or choose another one"; fi
        if busy 80; then die "port 80 is taken; it is needed for the certificate (Let's Encrypt)"; fi
        ARGS="$DOMAIN --http=0.0.0.0:80 --https=0.0.0.0:$PORT"
    else
        PORT=$(ask "Local port" "8090")
        if busy "$PORT"; then die "port $PORT is taken; choose another one"; fi
        ARGS="--http=127.0.0.1:$PORT"
        HEADER="X-Forwarded-For"
    fi
    OWNER=$(ask "Owner's username" "admin")
    cat > "$ENV_FILE" <<CONF
# Arguments of "nexra-chat serve".
CHAT_ARGS=$ARGS
# Behind a proxy: the header in which it passes the visitor's address on.
CHAT_PROXY_HEADER=$HEADER
CONF
fi

cat > "$UNIT" <<UNITFILE
[Unit]
Description=Nexra Chat
After=network-online.target
Wants=network-online.target

[Service]
User=nexra-chat
EnvironmentFile=$ENV_FILE
ExecStart=$BIN serve --dir $DATA \$CHAT_ARGS
Restart=always
RestartSec=2
LimitNOFILE=65536
MemoryMax=400M
AmbientCapabilities=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
UNITFILE

if [ -n "$OWNER" ]; then
    say "The owner's account (write the password down; it is not shown again)"
    (cd "$DATA" && runuser -u nexra-chat -- "$BIN" owner "$OWNER" --dir "$DATA")
fi

systemctl daemon-reload
systemctl enable nexra-chat >/dev/null 2>&1
systemctl restart nexra-chat
sleep 3
systemctl is-active --quiet nexra-chat || { journalctl -u nexra-chat -n 30 --no-pager; die "nexra-chat did not start"; }
say "nexra-chat is running"

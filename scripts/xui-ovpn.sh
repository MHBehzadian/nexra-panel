#!/usr/bin/env bash
# Send ALL users of an installed 3x-ui panel through an OpenVPN config.
#
#   bash xui-ovpn.sh client.ovpn    connect, test, then route everyone through it
#   bash xui-ovpn.sh --undo         disconnect and put the old routing rules back
#
# Xray cannot speak OpenVPN, so the openvpn client keeps the network card
# "tun-xui" up and the outbound "ovpn-out" sends only Xray's traffic into it.
# The server's own routes and DNS are never changed, so SSH stays reachable.
# If a folder "openvpn-portable" lies next to this script, OpenVPN is taken from
# there and nothing is downloaded.
# Nobody is moved unless real traffic passes through the tunnel first.
set -euo pipefail

DIR=/usr/local/x-ui
DB=/etc/x-ui/x-ui.db
HOME_DIR=/etc/xui-ovpn
UNIT=/etc/systemd/system/xui-ovpn.service
LOG=/var/log/xui-ovpn.log
PORTABLE=/opt/openvpn-portable
DEV=tun-xui

say()  { printf '\033[32m[+]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[!]\033[0m %s\n' "$*"; }
die()  { printf '\033[31m[x]\033[0m %s\n' "$*" >&2; exit 1; }

MODE=apply CONF=""
case ${1:-} in
  --undo) MODE=undo ;;
  ""|-h|--help) sed -n '2,12p' "$0"; exit 0 ;;
  *) CONF=$1 ;;
esac

[[ $EUID -eq 0 ]] || die "run as root"
[[ -f $DB ]] || die "the 3x-ui panel is not installed here"
case $(uname -m) in
  x86_64|amd64) XRAY=$DIR/bin/xray-linux-amd64 ;;
  aarch64|arm64) XRAY=$DIR/bin/xray-linux-arm64 ;;
  *) die "unsupported CPU: $(uname -m)" ;;
esac
[[ -x $XRAY ]] || die "xray not found: $XRAY"
umask 077
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

cat > "$WORK/panel.py" <<'PY'
import json, os, re, sqlite3, subprocess, sys, time
mode, db_path, xray, work, dev = sys.argv[1:6]
TAG, SAVED = "ovpn-out", "/etc/xui-ovpn/old-rules.json"
OUT = {"tag": TAG, "protocol": "freedom", "settings": {"domainStrategy": "ForceIPv4"},
       "streamSettings": {"sockopt": {"interface": dev}}}
DNS = {"servers": ["1.1.1.1", "8.8.8.8"], "queryStrategy": "UseIPv4"}

def write(name, data):
    path = os.path.join(work, name)
    with open(path, "w") as f: json.dump(data, f)
    return path

if mode == "test":
    cfg = write("test.json", {"log": {"loglevel": "warning"}, "dns": DNS, "outbounds": [OUT],
        "inbounds": [{"listen": "127.0.0.1", "port": 39877, "protocol": "socks", "settings": {"udp": True}}]})
    x = subprocess.Popen([xray, "run", "-c", cfg], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(1.5)
    good = []
    try:
        for url in ("http://api.ipify.org", "http://checkip.amazonaws.com", "http://icanhazip.com"):
            r = subprocess.run(["curl", "-fsS", "-m", "12", "--noproxy", "", "-x", "socks5h://127.0.0.1:39877", url],
                               capture_output=True, text=True)
            ip = r.stdout.strip()
            if re.fullmatch(r"[0-9a-fA-F.:]+", ip): good.append(ip)
    finally:
        x.terminate(); x.wait()
    if not good: sys.exit(1)
    print(good[0]); sys.exit(0)

db = sqlite3.connect(db_path, timeout=20)
row = db.execute("select value from settings where key='xrayTemplateConfig'").fetchone()
if row is None:
    sys.exit("the panel has no saved Xray settings yet: open Xray Configs in the panel, press Save, then run this again")
t = json.loads(row[0])
rules = t["routing"]["rules"]
general = lambda r: r.get("network") == "tcp,udp" and set(r) <= {"type", "network", "outboundTag", "balancerTag"}
ours = lambda r: r.get("outboundTag") == TAG
per_inbound = lambda r: (r.get("inboundTag") and r["inboundTag"] != ["api"]
                         and r.get("outboundTag") not in ("blocked", "direct"))
t["outbounds"] = [o for o in t["outbounds"] if o.get("tag") != TAG]
if mode == "apply":
    old = [[i, r] for i, r in enumerate(rules) if not ours(r) and (general(r) or per_inbound(r))]
    if old or not os.path.exists(SAVED):
        with open(SAVED, "w") as f: json.dump(old, f)
    for _, r in old: print("replaced rule:", r.get("inboundTag") or "all users", "->", r.get("outboundTag") or r.get("balancerTag"))
    gone = [r for _, r in old]
    t["routing"]["rules"] = [r for r in rules if r not in gone and not ours(r)] + [
        {"type": "field", "network": "tcp,udp", "outboundTag": TAG}]
    t["outbounds"].append(OUT)
    if not (t.get("dns") or {}).get("servers"): t["dns"] = DNS
else:
    t["routing"]["rules"] = rules = [r for r in rules if not ours(r)]
    for i, r in json.load(open(SAVED)) if os.path.exists(SAVED) else []:
        if not ours(r) and r not in rules: rules.insert(i, r)
r = subprocess.run([xray, "run", "-test", "-c", write("new.json", t)], capture_output=True, text=True,
                   env={**os.environ, "XRAY_LOCATION_ASSET": os.path.dirname(xray)})
if r.returncode: sys.exit("Xray refuses the new settings, nothing changed: " + (r.stdout + r.stderr)[-400:])
with db:
    db.execute("update settings set value=? where key='xrayTemplateConfig'", (json.dumps(t, indent=2, ensure_ascii=False),))
PY
panel() { python3 "$WORK/panel.py" "$1" "$DB" "$XRAY" "$WORK" "$DEV"; }

change_panel() {
  mkdir -p /root/x-ui-backups
  local backup; backup=/root/x-ui-backups/x-ui-$(date +%Y%m%d-%H%M%S).db
  python3 -c 'import sqlite3,sys; a=sqlite3.connect(sys.argv[1]); b=sqlite3.connect(sys.argv[2]); a.backup(b); b.close()' "$DB" "$backup"
  panel "$1" || return 1
  systemctl restart x-ui
  for _ in $(seq 15); do
    sleep 1
    systemctl is-active --quiet x-ui && pgrep -f "bin/xray-linux" >/dev/null && { say "database backup: $backup"; return 0; }
  done
  warn "Xray did not start, putting the old settings back"
  systemctl stop x-ui; cp "$backup" "$DB"; rm -f "$DB-wal" "$DB-shm"; systemctl start x-ui
  return 1
}

stop_vpn() {
  systemctl disable --now xui-ovpn >/dev/null 2>&1 || true
  ip link delete "$DEV" 2>/dev/null || true
  rm -f "$UNIT"; systemctl daemon-reload
}

if [[ $MODE == undo ]]; then
  change_panel undo || die "nothing was undone"
  stop_vpn
  rm -rf "$HOME_DIR" "$PORTABLE"
  say "OpenVPN is off and the old routing rules are back"
  exit 0
fi

[[ -f $CONF ]] || die "no such file: $CONF"
grep -qE '^[[:space:]]*remote[[:space:]]' "$CONF" || die "this is not an OpenVPN client config: $CONF"
grep -qE '^[[:space:]]*dev[[:space:]]+tap' "$CONF" && die "tap configs are not supported"
works() { [[ -n $1 && $("$1" --version 2>/dev/null || true) == OpenVPN* ]]; }
OVPN=$(command -v openvpn || true)
BUNDLE=$(dirname "$(readlink -f "$0")")/openvpn-portable
if ! works "$OVPN" && [[ -x $BUNDLE/openvpn ]]; then
  say "installing the openvpn that came with this script"
  rm -rf "$PORTABLE"; cp -r "$BUNDLE" "$PORTABLE"; chmod -R u=rwX,go=rX "$PORTABLE"
  OVPN=$PORTABLE/run
  works "$OVPN" || die "the included openvpn does not run on this server; nothing changed"
elif ! works "$OVPN"; then
  say "installing openvpn (at most 2 minutes)"
  timeout -k 5 120 sh -c 'apt-get install -y -q openvpn || { apt-get update -q && apt-get install -y -q openvpn; }' </dev/null >"$WORK/apt.log" 2>&1 \
    || { tail -5 "$WORK/apt.log"; die "could not download openvpn; nothing changed"; }
  systemctl disable --now openvpn >/dev/null 2>&1 || true
  OVPN=$(command -v openvpn)
fi
[[ -c /dev/net/tun ]] || die "this server has no TUN device (/dev/net/tun); ask the datacenter to turn it on"

mkdir -p "$HOME_DIR"
# Anything that could change the server's routes or DNS, or run a program, is left out.
DROP='up|down|up-restart|down-pre|up-delay|route-up|route-pre-down|ipchange|tls-verify|plugin|script-security|redirect-gateway|redirect-private|route|route-ipv6|route-nopull|route-noexec|route-method|route-delay|dhcp-option|block-outside-dns|block-ipv6|register-dns|dev|dev-type|dev-node|daemon|log|log-append|status|writepid|user|group|chroot|cd|management.*|verb|mute|auth-user-pass|auth-nocache|askpass|iproute|config'
CONF=$(readlink -f "$CONF")
tr -d '\r' < "$CONF" | sed -E "/^[[:space:]]*($DROP)([[:space:]]|\$)/d" > "$WORK/client.conf"
if grep -qE '^[[:space:]]*auth-user-pass' "$CONF"; then
  if [[ -f $HOME_DIR/login ]]; then
    say "using the saved username and password"
  else
    read -rp "OpenVPN username: " U </dev/tty
    read -rsp "OpenVPN password (hidden): " P </dev/tty; echo
    printf '%s\n%s\n' "$U" "$P" > "$WORK/login"
    cp "$WORK/login" "$HOME_DIR/login"
  fi
  echo "auth-user-pass $HOME_DIR/login" >> "$WORK/client.conf"
fi
cat >> "$WORK/client.conf" <<EOF
ignore-unknown-option data-ciphers disable-dco
disable-dco
dev $DEV
dev-type tun
route-noexec
script-security 1
auth-nocache
verb 2
log $LOG
EOF
cp "$WORK/client.conf" "$HOME_DIR/client.conf"

# The card outlives openvpn: while the tunnel is down it leads nowhere, so
# users' traffic can never leave through the server's own connection instead.
cat > "$UNIT" <<EOF
[Unit]
Description=OpenVPN tunnel for the 3x-ui panel
After=network-online.target
Wants=network-online.target
Before=x-ui.service
StartLimitIntervalSec=0

[Service]
ExecStartPre=/bin/sh -c 'ip link show $DEV >/dev/null 2>&1 || ip tuntap add dev $DEV mode tun; echo 2 > /proc/sys/net/ipv4/conf/$DEV/rp_filter'
ExecStart=$OVPN --cd $(dirname "$CONF") --config $HOME_DIR/client.conf
Restart=always
RestartSec=15

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
: > "$LOG"
say "connecting to $(awk '$1=="remote"{print $2" "$3; exit}' "$HOME_DIR/client.conf")"
systemctl restart xui-ovpn

fail() {
  echo "--- last lines of the OpenVPN log"; tail -n 12 "$LOG"
  if grep -q AUTH_FAILED "$LOG"; then rm -f "$HOME_DIR/login"; warn "the username or password is wrong, or the account is used elsewhere"; fi
  [[ -n $WAS ]] || stop_vpn
  die "$1; users were NOT moved"
}
WAS=$(grep -l '"ovpn-out"' "$DIR/bin/config.json" 2>/dev/null || true)
for i in $(seq 45); do
  grep -q "Initialization Sequence Completed" "$LOG" && break
  grep -q AUTH_FAILED "$LOG" && fail "login refused"
  ((i < 45)) || fail "the OpenVPN server did not answer within 45 seconds"
  sleep 1
done
say "connected, testing real traffic"
IP=$(panel test) || fail "connected, but no internet through the tunnel"
say "tunnel works, exit IP: $IP"
change_panel apply || die "users were NOT moved"
systemctl enable xui-ovpn >/dev/null 2>&1
say "done: all users now go out through OpenVPN ($IP)"
say "refresh the panel page (Ctrl+F5) before you press Save there"

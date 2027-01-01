#!/usr/bin/env bash
# 3x-ui v2.9.4: install the panel if it is missing, then send ALL users
# through a WireGuard config as an Xray outbound.
#
#   bash xui-wg.sh wg.conf                  route everyone through WireGuard
#   bash xui-wg.sh wg.conf --iran-direct    same, but Iranian sites go direct
#   bash xui-wg.sh wg.conf --tarball FILE   install from a local release file
#   bash xui-wg.sh --undo                   remove the outbound and its rules
#
# An installed panel is never reinstalled; users and inbounds are not touched.
set -euo pipefail

VERSION=v2.9.4
DIR=/usr/local/x-ui
DB=/etc/x-ui/x-ui.db
CONF="" TARBALL="" MODE=apply IRAN=0 FORCE=0 MTU=""

say()  { printf '\033[32m[+]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[!]\033[0m %s\n' "$*"; }
die()  { printf '\033[31m[x]\033[0m %s\n' "$*" >&2; exit 1; }

while (($#)); do
  case $1 in
    --iran-direct) IRAN=1 ;;
    --tarball) TARBALL=${2:?--tarball needs a file}; shift ;;
    --mtu) MTU=${2:?--mtu needs a number}; shift ;;
    --undo) MODE=undo ;;
    --force) FORCE=1 ;;
    -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
    -*) die "unknown option: $1" ;;
    *) CONF=$1 ;;
  esac
  shift
done

[[ $EUID -eq 0 ]] || die "run as root"
umask 077
WORK=$(mktemp -d)
TEST_PID=""
trap '[[ -n $TEST_PID ]] && kill "$TEST_PID" 2>/dev/null; rm -rf "$WORK"' EXIT

need=()
for c in curl tar openssl python3; do command -v $c >/dev/null || need+=("$c"); done
if ((${#need[@]})); then
  say "installing: ${need[*]}"
  if command -v apt-get >/dev/null; then apt-get update -q && apt-get install -y -q "${need[@]}" ca-certificates
  elif command -v dnf >/dev/null; then dnf install -y -q "${need[@]}"
  else die "please install: ${need[*]}"; fi
fi

case $(uname -m) in
  x86_64|amd64) ARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64 ;;
  *) die "unsupported CPU: $(uname -m)" ;;
esac
XRAY=$DIR/bin/xray-linux-$ARCH

if [[ $MODE == apply ]]; then
  if [[ -z $CONF ]]; then
    echo "Paste the WireGuard config, then press Enter and Ctrl+D:"
    CONF=$WORK/wg.conf; cat > "$CONF"
  fi
  [[ -r $CONF ]] || die "cannot read $CONF"
fi

# ---------------------------------------------------------------- panel
install_panel() {
  local tgz=$TARBALL port user pass path ip cert=/etc/x-ui/cert
  if [[ -z $tgz ]]; then
    tgz=$WORK/x-ui.tar.gz
    say "downloading 3x-ui $VERSION"
    curl -fL --retry 3 --connect-timeout 15 -o "$tgz" \
      "https://github.com/MHSanaei/3x-ui/releases/download/$VERSION/x-ui-linux-$ARCH.tar.gz" ||
      die "GitHub is not reachable. Copy x-ui-linux-$ARCH.tar.gz to this server and use --tarball FILE"
  fi
  tar -xzf "$tgz" -C "$WORK" && [[ -x $WORK/x-ui/x-ui || -f $WORK/x-ui/x-ui ]] || die "bad release file: $tgz"
  [[ -f $WORK/x-ui/bin/xray-linux-$ARCH ]] || die "the release file is not for $ARCH"

  mkdir -p /etc/x-ui /var/log/x-ui "$cert"
  rm -rf "$DIR"; cp -r "$WORK/x-ui" "$DIR"
  chmod 755 "$DIR" "$DIR/bin" "$DIR/x-ui" "$DIR/x-ui.sh" "$XRAY"
  install -m755 "$DIR/x-ui.sh" /usr/bin/x-ui
  local unit=x-ui.service.rhel
  command -v apt-get >/dev/null && unit=x-ui.service.debian
  install -m644 "$DIR/$unit" /etc/systemd/system/x-ui.service

  rnd() { openssl rand -hex 32 | cut -c1-"$1"; }
  port=$(python3 -c 'import socket,random
while True:
    p=random.randint(10000,60000); s=socket.socket()
    try: s.bind(("",p)); print(p); break
    except OSError: pass')
  user=$(rnd 10) pass=$(rnd 18) path=$(rnd 16)
  ip=$(hostname -I 2>/dev/null | awk '{print $1}'); ip=${ip:-127.0.0.1}
  # Self-signed, so the login is at least encrypted from the first minute.
  openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj "/CN=$ip" \
    -keyout "$cert/panel.key" -out "$cert/panel.crt" 2>/dev/null
  (cd "$DIR"
   ./x-ui setting -username "$user" -password "$pass" -port "$port" -webBasePath "$path"
   ./x-ui cert -webCert "$cert/panel.crt" -webCertKey "$cert/panel.key"
   ./x-ui migrate) >"$WORK/setup.log" 2>&1 || { cat "$WORK/setup.log"; die "panel setup failed"; }
  printf 'URL:      https://%s:%s/%s/\nUsername: %s\nPassword: %s\n' \
    "$ip" "$port" "$path" "$user" "$pass" > /root/x-ui-login.txt
  systemctl daemon-reload
  systemctl enable x-ui >/dev/null 2>&1
  systemctl start x-ui
  say "panel $VERSION installed (login saved in /root/x-ui-login.txt):"
  cat /root/x-ui-login.txt
}

if [[ -x $DIR/x-ui && -f $DB ]]; then
  say "panel found: version $("$DIR/x-ui" -v 2>/dev/null | tail -1)"
elif [[ -e $DIR || -f $DB ]]; then
  die "found a half-installed panel ($DIR / $DB). Nothing was changed."
elif [[ $MODE == undo ]]; then
  die "no panel is installed here"
else
  install_panel
fi
[[ -x $XRAY ]] || die "Xray not found at $XRAY"

# ---------------------------------------------------------------- template
cat > "$WORK/edit.py" <<'PY'
import base64, ipaddress, json, os, re, sqlite3, sys, time

TAG = "wg-out"
CATCH_ALL = {"type": "field", "network": "tcp,udp", "outboundTag": TAG}
IR_DOMAIN, IR_IP = ["ext:geosite_IR.dat:ir"], ["ext:geoip_IR.dat:ir"]
DNS_SERVERS = ["1.1.1.1", "8.8.8.8"]
# What 3x-ui 2.9.4 uses until the Xray page is saved for the first time.
DEFAULT = json.loads('''{"log":{"access":"none","dnsLog":false,"error":"","loglevel":"warning","maskAddress":""},
"api":{"tag":"api","services":["HandlerService","LoggerService","StatsService"]},
"inbounds":[{"tag":"api","listen":"127.0.0.1","port":62789,"protocol":"tunnel","settings":{"address":"127.0.0.1"}}],
"outbounds":[{"tag":"direct","protocol":"freedom","settings":{"domainStrategy":"AsIs","redirect":"","noises":[]}},
{"tag":"blocked","protocol":"blackhole","settings":{}}],
"policy":{"levels":{"0":{"statsUserDownlink":true,"statsUserUplink":true}},
"system":{"statsInboundDownlink":true,"statsInboundUplink":true,"statsOutboundDownlink":false,"statsOutboundUplink":false}},
"routing":{"domainStrategy":"AsIs","rules":[{"type":"field","inboundTag":["api"],"outboundTag":"api"},
{"type":"field","outboundTag":"blocked","ip":["geoip:private"]},
{"type":"field","outboundTag":"blocked","protocol":["bittorrent"]}]},
"stats":{},"metrics":{"tag":"metrics_out","listen":"127.0.0.1:11111"}}''')


def stop(msg):
    sys.exit("\033[31m[x]\033[0m " + msg)


def warn(msg):
    print("\033[33m[!]\033[0m " + msg)


def read_conf(path):
    iface, peers, cur = {}, [], None
    for line in open(path, encoding="utf-8-sig"):
        line = re.split(r"[#;]", line, maxsplit=1)[0].strip()
        if not line:
            continue
        if line.startswith("["):
            name = line.strip("[] ").lower()
            if name == "interface":
                cur = iface
            elif name == "peer":
                cur = {}
                peers.append(cur)
            else:
                stop(f"unknown section {line}")
            continue
        key, eq, val = line.partition("=")
        if not eq or cur is None:
            stop("this does not look like a WireGuard config ([Interface] / [Peer])")
        key, val = key.strip().lower(), val.strip()
        cur[key] = cur[key] + "," + val if key in cur and key in ("address", "allowedips") else val
    return iface, peers


def split(v):
    return [x.strip() for x in v.split(",") if x.strip()]


def key32(v, name):
    try:
        ok = len(base64.b64decode(v, validate=True)) == 32
    except Exception:
        ok = False
    if not ok:
        stop(f"{name} is missing or is not a valid WireGuard key")
    return v


def build(path, mtu):
    iface, peers = read_conf(path)
    # AmneziaWG: junk packets are optional, changed headers and sizes are not.
    for k in ("s1", "s2", "s3", "s4"):
        if iface.get(k, "0") != "0":
            stop("this is an AmneziaWG config; Xray only speaks plain WireGuard")
    for i in "1234":
        if iface.get("h" + i, i) != i:
            stop("this is an AmneziaWG config; Xray only speaks plain WireGuard")
    if "jc" in iface:
        warn("AmneziaWG junk packets (Jc/Jmin/Jmax) are ignored; Xray cannot send them")
    if not peers:
        stop("the config has no [Peer]")
    addrs = []
    for a in split(iface.get("address", "")):
        ip = ipaddress.ip_interface(a).ip
        addrs.append(f"{ip}/{ip.max_prefixlen}")  # Xray accepts only /32 and /128
    if not addrs:
        stop("the config has no Address")
    v6 = any(":" in a for a in addrs)
    out, hosts = [], []
    for p in peers:
        ep = p.get("endpoint", "")
        host, _, port = ep.rpartition(":")
        if not host or not port.isdigit():
            stop("a [Peer] has no valid Endpoint (host:port)")
        try:
            ipaddress.ip_address(host.strip("[]"))
        except ValueError:
            hosts.append(host)
        peer = {"publicKey": key32(p.get("publickey", ""), "PublicKey"),
                "allowedIPs": split(p.get("allowedips", "")) or ["0.0.0.0/0", "::/0"],
                "endpoint": ep}
        if p.get("presharedkey"):
            peer["preSharedKey"] = key32(p["presharedkey"], "PresharedKey")
        ka = p.get("persistentkeepalive", "25")
        peer["keepAlive"] = int(ka) if ka.isdigit() and int(ka) else 25
        out.append(peer)
    settings = {"mtu": int(mtu or iface.get("mtu") or 1420),
                "secretKey": key32(iface.get("privatekey", ""), "PrivateKey"),
                "address": addrs, "workers": 2,
                "domainStrategy": "ForceIPv4v6" if v6 else "ForceIPv4",
                "peers": out,
                # Userspace: never touches the routes of the server itself.
                "noKernelTun": True}
    if iface.get("reserved"):
        settings["reserved"] = [int(x) for x in split(iface["reserved"].strip("[]"))]
    return {"tag": TAG, "protocol": "wireguard", "settings": settings}, hosts, v6


def load(db):
    row = db.execute("select value from settings where key='xrayTemplateConfig'").fetchone()
    if not row or not row[0].strip():
        return json.loads(json.dumps(DEFAULT))
    t = json.loads(row[0])
    while "xraySetting" in t and "outbounds" not in t:
        t = t["xraySetting"]
        t = json.loads(t) if isinstance(t, str) else t
    return t


def ours(rule):
    return (rule.get("outboundTag") == TAG or
            rule.get("domain") == IR_DOMAIN or rule.get("ip") == IR_IP)


def clean(t):
    t["outbounds"] = [o for o in t.get("outbounds") or [] if o.get("tag") != TAG]
    r = t.setdefault("routing", {})
    r["rules"] = [x for x in r.get("rules") or [] if not ours(x)]
    d = t.get("dns")
    if isinstance(d, dict):
        d["servers"] = [s for s in d.get("servers") or []
                        if not (isinstance(s, dict) and s.get("tag") == TAG + "-endpoint")]
        if d["servers"] == DNS_SERVERS and set(d) <= {"servers", "queryStrategy"}:
            del t["dns"]
    return t


def merge(t, conf, mtu, iran):
    wg, hosts, v6 = build(conf, mtu)
    clean(t)
    free = next((o["tag"] for o in t["outbounds"] if o.get("protocol") == "freedom" and o.get("tag")), None)
    if not free:
        free = "direct"
        t["outbounds"].insert(0, {"tag": free, "protocol": "freedom", "settings": {}})
    t["outbounds"].append(wg)
    rules = t["routing"]["rules"]
    api = {"type": "field", "inboundTag": ["api"], "outboundTag": "api"}
    if not any(x.get("outboundTag") == "api" for x in rules):
        rules.insert(0, api)
    black = {o.get("tag") for o in t["outbounds"] if o.get("protocol") == "blackhole"}
    for x in rules:
        if x.get("outboundTag") not in black | {"api"}:
            warn("an older rule still wins over WireGuard: " + json.dumps(x, ensure_ascii=False))
    if iran:
        rules.append({"type": "field", "domain": IR_DOMAIN, "outboundTag": free})
        rules.append({"type": "field", "ip": IR_IP, "outboundTag": free})
    rules.append(CATCH_ALL)
    # The WireGuard outbound resolves names on this server. Without this block it
    # would use the local (filtered) resolver; with it, lookups use the tunnel.
    d = t.get("dns")
    if not (isinstance(d, dict) and d.get("servers")):
        t["dns"] = d = {"servers": list(DNS_SERVERS), "queryStrategy": "UseIP" if v6 else "UseIPv4"}
    else:
        warn("the panel already has its own DNS settings; they are kept")
    if hosts:  # the endpoint's own name cannot be looked up through the tunnel
        d["servers"].insert(0, {"tag": TAG + "-endpoint", "address": "localhost",
                                "domains": ["full:" + h for h in hosts], "skipFallback": True})
    return t


def dump(obj, path):
    with open(path, "w") as f:
        json.dump(obj, f, indent=2, ensure_ascii=False)


cmd, dbfile, work = sys.argv[1:4]
db = sqlite3.connect(dbfile, timeout=20)
if cmd == "prepare":
    mode, conf, mtu, iran, socks = sys.argv[4:9]
    t = load(db)
    if mode == "undo":
        dump(clean(t), work + "/new.json")
    else:
        t = merge(t, conf, mtu, iran == "1")
        dump(t, work + "/new.json")
        dump({"log": {"loglevel": "warning"}, "dns": t["dns"],
              "inbounds": [{"listen": "127.0.0.1", "port": int(socks), "protocol": "socks", "settings": {"udp": True}}],
              "outbounds": [o for o in t["outbounds"] if o["tag"] == TAG]}, work + "/test.json")
elif cmd == "save":
    backup = sqlite3.connect(sys.argv[4])
    db.backup(backup)
    backup.close()
    row = db.execute("select value from settings where key='xrayTemplateConfig'").fetchone()
    dump({"old": row[0] if row else None}, work + "/old.json")
    value = open(work + "/new.json").read()
elif cmd == "restore":
    value = json.load(open(work + "/old.json"))["old"]
if cmd in ("save", "restore"):
    with db:
        db.execute("delete from settings where key='xrayTemplateConfig'")
        if value is not None:
            db.execute("insert into settings(key,value) values('xrayTemplateConfig',?)", (value,))
PY

# A new panel needs a moment to create its tables.
for _ in {1..20}; do
  python3 - "$DB" <<<'import sqlite3,sys; sqlite3.connect(sys.argv[1]).execute("select 1 from settings limit 1")' 2>/dev/null && break
  sleep 1
done

SOCKS=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
python3 "$WORK/edit.py" prepare "$DB" "$WORK" "$MODE" "$CONF" "$MTU" "$IRAN" "$SOCKS"
export XRAY_LOCATION_ASSET=$DIR/bin
"$XRAY" run -test -c "$WORK/new.json" >"$WORK/check.log" 2>&1 ||
  { tail -5 "$WORK/check.log"; die "Xray refused the new config. Nothing was changed."; }

# ---------------------------------------------------------------- try the tunnel first
if [[ $MODE == apply ]]; then
  say "testing the WireGuard tunnel before any user is moved"
  "$XRAY" run -c "$WORK/test.json" >"$WORK/test.log" 2>&1 &
  TEST_PID=$!
  sleep 2
  EXIT_IP=""
  for url in http://api.ipify.org http://checkip.amazonaws.com http://icanhazip.com; do
    EXIT_IP=$(curl -fsS -m 12 --noproxy '' -x "socks5h://127.0.0.1:$SOCKS" "$url" 2>/dev/null | tr -d '[:space:]') || true
    [[ $EXIT_IP =~ ^[0-9a-fA-F.:]+$ ]] && break
    EXIT_IP=""
  done
  kill "$TEST_PID" 2>/dev/null || true; wait "$TEST_PID" 2>/dev/null || true; TEST_PID=""
  if [[ -n $EXIT_IP ]]; then
    say "tunnel works, exit IP: $EXIT_IP"
  else
    tail -5 "$WORK/test.log"
    ((FORCE)) || die "no traffic passes through this WireGuard config from here, so users were NOT moved."
    warn "tunnel test failed; going on because of --force"
  fi
fi

# ---------------------------------------------------------------- apply
running() {
  local i
  for i in {1..20}; do
    sleep 1
    systemctl is-active --quiet x-ui && pgrep -f "bin/xray-linux-$ARCH" >/dev/null || continue
    if [[ $MODE == undo ]]; then ! grep -q '"wg-out"' "$DIR/bin/config.json" && return 0
    else grep -q '"wg-out"' "$DIR/bin/config.json" && return 0; fi
  done
  return 1
}

mkdir -p /root/x-ui-backups
BACKUP=/root/x-ui-backups/x-ui-$(date +%Y%m%d-%H%M%S).db
python3 "$WORK/edit.py" save "$DB" "$WORK" "$BACKUP"
systemctl restart x-ui
if ! running; then
  python3 "$WORK/edit.py" restore "$DB" "$WORK"
  systemctl restart x-ui
  die "Xray did not come up with the new config; the old one was put back. See: journalctl -u x-ui -n 50"
fi

if [[ $MODE == undo ]]; then say "WireGuard outbound removed; users go out directly again"
else say "done: all users now go out through WireGuard ($EXIT_IP)"; fi
say "database backup: $BACKUP"

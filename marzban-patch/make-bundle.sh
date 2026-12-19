#!/usr/bin/env bash
# Builds nexra-marzban-patch.sh: one self-contained file with install.sh and
# the patch files inside, for servers that can't download from this
# (private) repository. Copy it to the Marzban server and run:
#   sudo bash nexra-marzban-patch.sh install      (or: rollback)
# Usage: marzban-patch/make-bundle.sh <output file>
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
out="${1:?usage: make-bundle.sh <output file>}"
rev="$(git -C "$here" rev-parse --short HEAD 2>/dev/null || echo unknown)"
{
  cat <<HEAD
#!/usr/bin/env bash
# Nexra subscription customization patch for Marzban 0.8.4 (nexra-panel $rev).
# Usage: sudo bash \$0 install   |   sudo bash \$0 rollback
set -euo pipefail
work="\$(mktemp -d)"
trap 'rm -rf "\$work"' EXIT
base64 -d > "\$work/patch.tar.gz" <<'PAYLOAD'
HEAD
  tar -C "$here/.." -czf - \
    marzban-patch/install.sh marzban-patch/nexra_sub.py \
    marzban-patch/v0.8.4/share.py marzban-patch/v0.8.4/subscription.py | base64 -w 76
  cat <<'TAIL'
PAYLOAD
tar -xzf "$work/patch.tar.gz" -C "$work"
NEXRA_PATCH_DIR="$work/marzban-patch" bash "$work/marzban-patch/install.sh" "${1:-}"
TAIL
} > "$out"
chmod +x "$out"
echo "Wrote $out ($rev)"

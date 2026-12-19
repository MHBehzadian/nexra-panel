#!/usr/bin/env bash
# Installs (or rolls back) the Nexra subscription customization patch on a
# Marzban 0.8.4 server installed the standard way in /opt/marzban.
#
#   install:   curl -fsSL <raw url>/marzban-patch/install.sh | sudo bash -s -- install <git ref>
#   rollback:  curl -fsSL <raw url>/marzban-patch/install.sh | sudo bash -s -- rollback
#
# Or from the single-file bundle (make-bundle.sh), which carries the patch
# files itself and needs no access to this repository:
#   sudo bash nexra-marzban-patch.sh install      (or: rollback)
#
# What install does, in order, stopping at the first problem before anything
# is changed:
#   1. checks Marzban is 0.8.4 and that /opt/marzban/custom/share.py, if there
#      is one, is either the earlier Nexra patch or this one;
#   2. downloads share.py, subscription.py and nexra_sub.py at <git ref> and
#      has Marzban's own Python check that they parse; downloads the
#      subscription pages below from their authors, each pinned to one
#      version and checked against its SHA-256 (a page that fails is skipped,
#      it is only not offered);
#   3. backs up docker-compose.yml and custom/ to /opt/marzban/nexra-backup-<time>;
#   4. puts the files in custom/, mounts them in docker-compose.yml, and
#      restarts the Marzban container (users drop for a few seconds);
#   5. waits for Marzban to come back. If it doesn't within two minutes,
#      it restores the backup and restarts Marzban as it was.

set -euo pipefail

MZ_DIR="${MZ_DIR:-/opt/marzban}"
CUSTOM="$MZ_DIR/custom"
COMPOSE="$MZ_DIR/docker-compose.yml"
REPO_RAW="${NEXRA_REPO_RAW:-https://raw.githubusercontent.com/MHBehzadian/nexra-panel}"
MARZBAN_VERSION="0.8.4"
# Where Marzban (nexra_sub.PAGES_DIR) reads the subscription pages from:
# inside /var/lib/marzban, which is already a volume.
PAGES_DIR="${PAGES_DIR:-/var/lib/marzban/nexra-pages}"

# Subscription pages written for Marzban: "slug|pinned download URL|sha256".
PAGES=(
  "marzban-sub|https://github.com/x0sina/marzban-sub/releases/download/sub2.1/index.html|29fc547919850a2cd17e01b498cad08222e2a81e027a3bef27af87a688fdde7c"
  "ashouri-01|https://raw.githubusercontent.com/MuhammadAshouri/marzban-templates/d67d0d4cc72a2cd312293f5a10127b8278b4cbf6/template-01/index.html|4b54b278a564656e836d8a3d0399af97a52aaf5d0cdb2cf8ae352da90e967b2f"
)
STARTUP_TIMEOUT=${STARTUP_TIMEOUT:-120}

# docker-compose mounts this patch needs, as "host path:container path".
MOUNTS=(
  "$CUSTOM/share.py:/code/app/subscription/share.py:ro"
  "$CUSTOM/subscription.py:/code/app/routers/subscription.py:ro"
  "$CUSTOM/nexra_sub.py:/code/app/subscription/nexra_sub.py:ro"
)

red()   { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
info()  { printf '==> %s\n' "$*"; }
die()   { red "ERROR: $*"; red "Nothing was changed."; exit 1; }

compose() { docker compose -f "$COMPOSE" "$@"; }

wait_for_marzban() {
  # $1: time the restart began (for docker logs --since)
  local since="$1" waited=0
  while (( waited < STARTUP_TIMEOUT )); do
    if compose logs --since "$since" marzban 2>&1 | grep -q "Application startup complete"; then
      return 0
    fi
    sleep 3
    waited=$(( waited + 3 ))
  done
  return 1
}

restart_marzban() {
  local since
  since="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
  compose up -d marzban
  wait_for_marzban "$since"
}

latest_backup() {
  ls -1d "$MZ_DIR"/nexra-backup-* 2>/dev/null | sort | tail -n 1
}

restore_backup() {
  local backup="$1"
  cp -a "$backup/docker-compose.yml" "$COMPOSE"
  rm -rf "$CUSTOM"
  if [[ -d "$backup/custom" ]]; then
    cp -a "$backup/custom" "$CUSTOM"
  fi
}

install_pages() {
  info "Installing subscription pages in $PAGES_DIR"
  mkdir -p "$PAGES_DIR"
  local entry slug url sha got
  for entry in "${PAGES[@]}"; do
    IFS='|' read -r slug url sha <<< "$entry"
    if [[ -f "$PAGES_DIR/$slug/index.html" ]] \
      && [[ "$(sha256sum "$PAGES_DIR/$slug/index.html" | cut -d' ' -f1)" == "$sha" ]]; then
      echo "    $slug: already installed"
      continue
    fi
    if ! curl -fsSL "$url" -o "$tmp/page.html"; then
      red "    $slug: download failed, skipped (it won't be offered)"
      continue
    fi
    got="$(sha256sum "$tmp/page.html" | cut -d' ' -f1)"
    if [[ "$got" != "$sha" ]]; then
      red "    $slug: file differs from the pinned version, skipped"
      continue
    fi
    mkdir -p "$PAGES_DIR/$slug"
    install -m 0644 "$tmp/page.html" "$PAGES_DIR/$slug/index.html"
    echo "    $slug: installed"
  done
}

do_rollback() {
  local backup
  backup="$(latest_backup)"
  [[ -n "$backup" ]] || die "no backup found in $MZ_DIR (nexra-backup-*)."
  info "Restoring $backup"
  restore_backup "$backup"
  info "Restarting Marzban as it was (users drop for a few seconds)"
  if restart_marzban; then
    green "Rolled back. Marzban is running as before the patch."
  else
    red "Marzban did not report startup within ${STARTUP_TIMEOUT}s. Check: cd $MZ_DIR && docker compose logs --tail 100 marzban"
    exit 1
  fi
}

do_install() {
  local ref="$1"
  # NEXRA_PATCH_DIR: a local copy of marzban-patch/ (the bundle sets it), in
  # place of downloading the files at <git ref>.
  [[ -n "$ref" || -n "${NEXRA_PATCH_DIR:-}" ]] || die "usage: install.sh install <git ref>"

  info "Checking Marzban"
  [[ -f "$COMPOSE" ]] || die "$COMPOSE not found."
  local version
  version="$(compose exec -T marzban sh -c "grep -o '__version__ = \"[^\"]*\"' /code/app/__init__.py" 2>/dev/null | cut -d'"' -f2 || true)"
  [[ "$version" == "$MARZBAN_VERSION" ]] || die "this patch is for Marzban $MARZBAN_VERSION; this server runs '${version:-unknown}'."

  if [[ -f "$CUSTOM/share.py" ]] && ! grep -q -e "nexra expired-remark patch" -e "nexra_sub" "$CUSTOM/share.py"; then
    die "$CUSTOM/share.py has changes this script doesn't know; not replacing it."
  fi
  local anchor_count
  anchor_count="$(grep -cE '^[[:space:]]*-[[:space:]]*/var/lib/marzban:/var/lib/marzban[[:space:]]*$' "$COMPOSE" || true)"
  [[ "$anchor_count" == "1" ]] || die "could not find the '/var/lib/marzban:/var/lib/marzban' volume line in $COMPOSE."

  info "Getting the patch (${NEXRA_PATCH_DIR:-$ref})"
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' EXIT
  if [[ -n "${NEXRA_PATCH_DIR:-}" ]]; then
    cp "$NEXRA_PATCH_DIR/v0.8.4/share.py" "$NEXRA_PATCH_DIR/v0.8.4/subscription.py" "$NEXRA_PATCH_DIR/nexra_sub.py" "$tmp/" \
      || die "patch files missing in $NEXRA_PATCH_DIR."
  else
    local base="$REPO_RAW/$ref/marzban-patch"
    curl -fsSL "$base/v0.8.4/share.py" -o "$tmp/share.py" || die "download of share.py failed."
    curl -fsSL "$base/v0.8.4/subscription.py" -o "$tmp/subscription.py" || die "download of subscription.py failed."
    curl -fsSL "$base/nexra_sub.py" -o "$tmp/nexra_sub.py" || die "download of nexra_sub.py failed."
  fi
  for f in share.py subscription.py nexra_sub.py; do
    compose exec -T marzban python -c "import ast, sys; ast.parse(sys.stdin.read())" < "$tmp/$f" \
      || die "$f does not parse with Marzban's Python."
  done

  install_pages

  local backup="$MZ_DIR/nexra-backup-$(date +%Y%m%d-%H%M%S)"
  while [[ -e "$backup" ]]; do sleep 1; backup="$MZ_DIR/nexra-backup-$(date +%Y%m%d-%H%M%S)"; done
  info "Backing up to $backup"
  mkdir -p "$backup"
  cp -a "$COMPOSE" "$backup/docker-compose.yml"
  if [[ -d "$CUSTOM" ]]; then
    cp -a "$CUSTOM" "$backup/custom"
  fi

  info "Installing files in $CUSTOM"
  mkdir -p "$CUSTOM"
  install -m 0644 "$tmp/share.py" "$tmp/subscription.py" "$tmp/nexra_sub.py" "$CUSTOM/"

  info "Adding mounts to docker-compose.yml"
  local mount
  for mount in "${MOUNTS[@]}"; do
    # Already mounted (however the host path is written) when some volume
    # already targets the same path in the container.
    local target="${mount#*:}"
    target="${target%:ro}"
    if ! grep -qE -- ":${target//./\\.}(:ro)?[[:space:]]*\$" "$COMPOSE"; then
      # Right after the /var/lib/marzban volume, with the same indentation.
      awk -v m="$mount" '
        { print }
        /^[[:space:]]*-[[:space:]]*\/var\/lib\/marzban:\/var\/lib\/marzban[[:space:]]*$/ {
          match($0, /^[[:space:]]*/); print substr($0, 1, RLENGTH) "- " m
        }' "$COMPOSE" > "$tmp/compose.yml"
      cat "$tmp/compose.yml" > "$COMPOSE"
    fi
  done
  if ! compose config -q; then
    red "docker-compose.yml is not valid after the change; restoring the backup."
    restore_backup "$backup"
    exit 1
  fi

  info "Restarting Marzban (users drop for a few seconds)"
  if restart_marzban; then
    green "Installed. Marzban is running with the Nexra patch."
    green "Backup of the previous setup: $backup"
    echo "Open 'کاستومایز اشتراک‌ها' in Nexra: it should say the settings are active on the server."
  else
    red "Marzban did not report startup within ${STARTUP_TIMEOUT}s; rolling back."
    compose logs --tail 60 marzban || true
    restore_backup "$backup"
    if restart_marzban; then
      red "Rolled back: Marzban is running as before. Send the log above to support."
    else
      red "Marzban still did not start after rollback. Check: cd $MZ_DIR && docker compose logs --tail 100 marzban"
    fi
    exit 1
  fi
}

[[ "$EUID" -eq 0 ]] || die "run as root."
command -v docker >/dev/null || die "docker not found."

case "${1:-}" in
  install)  do_install "${2:-}" ;;
  rollback) do_rollback ;;
  *) if [[ -n "${NEXRA_PATCH_DIR:-}" ]]; then echo "usage: bash nexra-marzban-patch.sh install | rollback"; else echo "usage: install.sh install <git ref> | rollback"; fi; exit 1 ;;
esac

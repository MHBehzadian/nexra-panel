#!/usr/bin/env bash
# Update Nexra Panel and the top-up bot on this server.
#
#   nexra-update.sh             update both (panel first)
#   nexra-update.sh --check     only find them and say what would happen
#   nexra-update.sh --panel     only the panel
#   nexra-update.sh --bot       only the bot
#   nexra-update.sh --build     build the panel image here instead of pulling it
#                               (when ghcr.io can't be reached)
#
# Panel: runs from a deploy folder holding docker-compose.yml, .env and data
# (e.g. /opt/whale-panel) on a local image name (nexra-panel:latest). GitHub
# Actions builds that image for every branch, so it is pulled from
# ghcr.io/mhbehzadian/nexra-panel:<branch>, tagged with the local name and the
# container recreated: nothing is built on this server.
#
# Bot: runs from its own git checkout, which is fast-forwarded to its branch
# and rebuilt with docker compose.
#
# Before either changes: its data folder is copied to /root/<name>-data-<time>
# and its current image tagged :backup-<time>. If it then fails to start, the
# previous image (and, for the bot, the previous code) is put back.
#
# Overrides: PANEL_BRANCH, BOT_BRANCH, PANEL_DIR, BOT_DIR, BACKUP_ROOT
set -euo pipefail

PANEL_BRANCH=${PANEL_BRANCH:-claude/relaxed-fermi-he37n0}
BOT_BRANCH=${BOT_BRANCH:-claude/epic-hopper-rnv9v1}
PANEL_REPO=mhbehzadian/nexra-panel
BOT_REPO=mhbehzadian/nexra-topup-bot
GHCR_IMAGE=ghcr.io/mhbehzadian/nexra-panel
BACKUP_ROOT=${BACKUP_ROOT:-/root}
STAMP=$(date +%F-%H%M)

DO_PANEL=1 DO_BOT=1 CHECK_ONLY=0 BUILD_PANEL=0 UPDATED=""
for arg in "$@"; do
  case $arg in
    --check) CHECK_ONLY=1 ;;
    --panel) DO_BOT=0 ;;
    --bot) DO_PANEL=0 ;;
    --build) BUILD_PANEL=1 ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $arg (see --help)"; exit 2 ;;
  esac
done

red()   { printf '\033[31m%s\033[0m\n' "$*"; }
green() { printf '\033[32m%s\033[0m\n' "$*"; }
step()  { printf '\n\033[1;36m==> %s\033[0m\n' "$*"; }
die()   { red "ERROR: $*"; exit 1; }

# ---- docker -----------------------------------------------------------------
if docker compose version >/dev/null 2>&1; then
  DC=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  DC=(docker-compose)
else
  die "docker compose not found"
fi
docker info >/dev/null 2>&1 || die "cannot talk to docker - run this script as root"

# ---- helpers ------------------------------------------------------------------
remote_of() {  # $1: folder -> "owner/repo", lowercased ("" if not a checkout)
  git -C "$1" remote get-url origin 2>/dev/null | tr '[:upper:]' '[:lower:]' \
    | sed -E 's#/+$##; s#\.git$##; s#^.*[/:]([^/:]+/[^/]+)$#\1#'
}

is_repo() { [ -n "$1" ] && [ -d "$1/.git" ] && [ "$(remote_of "$1")" = "$2" ]; }

workdir_of() {  # $1: container -> folder its docker compose project was started from
  docker inspect -f '{{index .Config.Labels "com.docker.compose.project.working_dir"}}' "$1" 2>/dev/null || true
}

mark_safe() {  # git refuses a checkout owned by another user until it is marked safe
  git -C "$1" status >/dev/null 2>&1 || git config --global --add safe.directory "$1"
}

image_id() { docker image inspect -f '{{.Id}}' "$1" 2>/dev/null || true; }

is_up() {  # $1: compose folder -> 0 while its container is running (not restarting)
  local ids states
  ids=$(cd "$1" && "${DC[@]}" ps -q 2>/dev/null || true)
  [ -n "$ids" ] || return 1
  # shellcheck disable=SC2086
  states=$(docker inspect -f '{{.State.Running}} {{.State.Restarting}}' $ids 2>/dev/null || true)
  grep -q '^true false' <<<"$states"
}

wait_running() {  # $1: compose folder  $2: label -> 0 once up and still up a moment later
  for _ in $(seq 1 40); do
    if is_up "$1"; then
      sleep 8  # not a crash loop
      if is_up "$1"; then
        green "$2 is running"
        return 0
      fi
    fi
    sleep 2
  done
  red "$2 is not running - last logs:"
  (cd "$1" && "${DC[@]}" logs --tail 40) || true
  return 1
}

backup_data() {  # $1: folder holding data/  $2: name -> copies data/ aside
  if [ -d "$1/data" ]; then
    cp -a "$1/data" "$BACKUP_ROOT/$2-data-$STAMP"
    green "data saved: $BACKUP_ROOT/$2-data-$STAMP"
  else
    red "no $1/data to back up - continuing"
  fi
}

# ---- find the panel -------------------------------------------------------------
PANEL_CONTAINER="" PANEL_IMAGE=""
if [ "$DO_PANEL" = 1 ]; then
  step "Finding the panel"
  # A running one first; a stopped one if that's all there is.
  while read -r name image; do
    repo=${image%:*}
    if [ "${repo##*/}" = "nexra-panel" ]; then
      PANEL_CONTAINER=$name PANEL_IMAGE=$image
      break
    fi
  done < <(docker ps --format '{{.Names}} {{.Image}}'; docker ps -a --format '{{.Names}} {{.Image}}')
  [ -n "$PANEL_CONTAINER" ] || die "no Nexra panel container found"
  PANEL_DIR=${PANEL_DIR:-$(workdir_of "$PANEL_CONTAINER")}
  if [ -z "$PANEL_DIR" ] || { [ ! -f "$PANEL_DIR/docker-compose.yml" ] && [ ! -f "$PANEL_DIR/compose.yml" ]; }; then
    die "panel container $PANEL_CONTAINER was not started with docker compose (set PANEL_DIR=...)"
  fi
  PANEL_TAG=${PANEL_BRANCH//\//-}
  green "container: $PANEL_CONTAINER   image: $PANEL_IMAGE   runs from: $PANEL_DIR"
  green "branch: $PANEL_BRANCH   -> $( [ "$BUILD_PANEL" = 1 ] && echo "built here" || echo "$GHCR_IMAGE:$PANEL_TAG")"
fi

# ---- find the bot -------------------------------------------------------------
BOT_BEFORE="" BOT_IMAGE=""
if [ "$DO_BOT" = 1 ]; then
  step "Finding the bot"
  while read -r name image; do
    dir=$(workdir_of "$name")
    if { [ -n "${BOT_DIR:-}" ] && [ "$dir" = "$BOT_DIR" ]; } || { [ -z "${BOT_DIR:-}" ] && is_repo "$dir" "$BOT_REPO"; }; then
      BOT_DIR=$dir BOT_IMAGE=$image
      break
    fi
  done < <(docker ps --format '{{.Names}} {{.Image}}'; docker ps -a --format '{{.Names}} {{.Image}}')
  [ -n "${BOT_DIR:-}" ] || die "no top-up bot container found (set BOT_DIR=...)"
  [ -f "$BOT_DIR/.env" ] || die "$BOT_DIR has no .env"
  mark_safe "$BOT_DIR"
  git -C "$BOT_DIR" fetch -q origin "$BOT_BRANCH" || die "cannot fetch $BOT_BRANCH from GitHub into $BOT_DIR"
  changes=$(git -C "$BOT_DIR" status --short --untracked-files=no)
  if [ -n "$changes" ]; then
    red "$BOT_DIR has changes that are not on GitHub:"
    echo "$changes"
    die "nothing was changed - send this output so those changes aren't lost"
  fi
  BOT_BEFORE=$(git -C "$BOT_DIR" rev-parse HEAD)
  BOT_AFTER=$(git -C "$BOT_DIR" rev-parse FETCH_HEAD)
  if ! git -C "$BOT_DIR" merge-base --is-ancestor "$BOT_BEFORE" "$BOT_AFTER"; then
    red "$BOT_DIR is at $(git -C "$BOT_DIR" log -1 --format='%h %s'), which is not part of $BOT_BRANCH on GitHub"
    die "nothing was changed - send this output"
  fi
  green "runs from: $BOT_DIR   branch: $BOT_BRANCH"
  if [ "$BOT_BEFORE" = "$BOT_AFTER" ]; then
    green "already up to date ($(git -C "$BOT_DIR" log -1 --format='%h %s' "$BOT_AFTER"))"
  else
    echo "new on GitHub:"
    git -C "$BOT_DIR" log --format='  %h %s' "$BOT_BEFORE..$BOT_AFTER" | head -20
  fi
fi

if [ "$CHECK_ONLY" = 1 ]; then
  echo
  green "Check only: nothing was changed."
  exit 0
fi

# ---- update the panel ---------------------------------------------------------
if [ "$DO_PANEL" = 1 ]; then
  step "Updating the panel"
  OLD_ID=$(image_id "$PANEL_IMAGE")
  if [ "$BUILD_PANEL" = 1 ]; then
    src=$(mktemp -d)
    curl -fsSL "https://codeload.github.com/$PANEL_REPO/tar.gz/refs/heads/$PANEL_BRANCH" \
      | tar xz -C "$src" --strip-components=1 || die "cannot download $PANEL_BRANCH"
    NEW_REF=$PANEL_IMAGE-new
    docker build -t "$NEW_REF" "$src" || die "panel build failed - nothing was changed"
    rm -rf "$src"
  else
    NEW_REF=$GHCR_IMAGE:$PANEL_TAG
    docker pull "$NEW_REF" || die "cannot pull $NEW_REF - nothing was changed (try --build)"
  fi

  if [ "$(image_id "$NEW_REF")" = "$OLD_ID" ]; then
    green "panel already up to date"
  else
    backup_data "$PANEL_DIR" whale-panel
    if [ -n "$OLD_ID" ]; then
      PANEL_BACKUP=${PANEL_IMAGE%:*}:backup-$STAMP
      docker tag "$PANEL_IMAGE" "$PANEL_BACKUP"
      green "current image kept as $PANEL_BACKUP"
    fi
    docker tag "$NEW_REF" "$PANEL_IMAGE"
    UPDATED+=" panel"
    (cd "$PANEL_DIR" && "${DC[@]}" up -d)
    if ! wait_running "$PANEL_DIR" "panel"; then
      if [ -n "${PANEL_BACKUP:-}" ]; then
        red "putting the previous panel back"
        docker tag "$PANEL_BACKUP" "$PANEL_IMAGE"
        (cd "$PANEL_DIR" && "${DC[@]}" up -d)
      fi
      die "the new panel did not start - the previous one is back"
    fi
  fi
fi

# ---- update the bot -----------------------------------------------------------
if [ "$DO_BOT" = 1 ]; then
  step "Updating the bot"
  if [ "$BOT_BEFORE" = "$BOT_AFTER" ] && [ "$(git -C "$BOT_DIR" rev-parse --abbrev-ref HEAD)" = "$BOT_BRANCH" ]; then
    green "bot already up to date"
  else
    backup_data "$BOT_DIR" topup-bot
    if [ -n "$BOT_IMAGE" ] && [ -n "$(image_id "$BOT_IMAGE")" ]; then
      BOT_BACKUP=${BOT_IMAGE%:*}:backup-$STAMP
      docker tag "$BOT_IMAGE" "$BOT_BACKUP"
      green "current image kept as $BOT_BACKUP"
    fi
    git -C "$BOT_DIR" checkout -q -B "$BOT_BRANCH" "$BOT_AFTER"
    UPDATED+=" bot"
    green "bot code: $(git -C "$BOT_DIR" log -1 --format='%h %s')"
    if ! (cd "$BOT_DIR" && "${DC[@]}" up -d --build) || ! wait_running "$BOT_DIR" "bot"; then
      red "putting the previous bot back"
      git -C "$BOT_DIR" checkout -q -B "$BOT_BRANCH" "$BOT_BEFORE"
      if [ -n "${BOT_BACKUP:-}" ]; then
        docker tag "$BOT_BACKUP" "$BOT_IMAGE"
        (cd "$BOT_DIR" && "${DC[@]}" up -d --no-build) || true
      fi
      die "the new bot did not start - the previous one is back"
    fi
    (cd "$BOT_DIR" && "${DC[@]}" logs --tail 15)
  fi
fi

step "Cleaning unused docker layers"
docker image prune -f >/dev/null && green "done (backup images are kept)"

echo
if [ -z "$UPDATED" ]; then
  green "Nothing new: everything was already up to date."
  exit 0
fi
green "Updated:$UPDATED - backups: $STAMP"
if [ "$DO_PANEL" = 1 ] && [ -n "${PANEL_BACKUP:-}" ]; then
  echo "Panel back to the previous version:  docker tag $PANEL_BACKUP $PANEL_IMAGE && (cd $PANEL_DIR && ${DC[*]} up -d)"
fi

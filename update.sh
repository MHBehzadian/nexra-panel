#!/bin/bash
# Update the panel from the image GitHub Actions built: no build on this server.
#   ./update.sh          pull the new image and restart
#   ./update.sh --build  build here instead (if ghcr.io can't be reached)
set -e
cd "$(dirname "$0")"

git pull --ff-only

if [ "$1" = "--build" ]; then
    docker compose up -d --build
else
    docker compose pull
    docker compose up -d
fi

docker image prune -f >/dev/null
docker compose logs --tail=20

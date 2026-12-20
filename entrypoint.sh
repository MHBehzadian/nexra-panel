#!/bin/bash
set -e

URLPATH=${URLPATH:-dashboard}

echo "Replacing frontend URL path with: $URLPATH"

find /app/frontend/dist -type f \( -name "*.js" -o -name "*.css" -o -name "*.html" \) \
    -exec sed -i "s|__URLPATH__|$URLPATH|g" {} +

# The image already holds a synced .venv (on PATH), so start it directly
# instead of `uv run`, which would check and possibly re-sync it first.
echo "Running migrations..."
cd /app/backend
alembic upgrade head

echo "Starting server..."
cd /app
exec python main.py

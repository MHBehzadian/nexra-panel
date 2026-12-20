# --- Frontend: build once, only the static files reach the final image ---
FROM node:20-slim AS frontend-build

WORKDIR /app/frontend

# Dependencies first, so a code-only change reuses the npm layer
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY frontend/ ./
RUN npm run build

# --- Backend ---
FROM python:3.12-slim

WORKDIR /app

COPY --from=ghcr.io/astral-sh/uv:latest /uv /uvx /bin/

ENV UV_COMPILE_BYTECODE=1 \
    UV_LINK_MODE=copy \
    PATH="/app/.venv/bin:$PATH" \
    PYTHONUNBUFFERED=1

# Python dependencies first, so a code-only change reuses this layer
COPY pyproject.toml uv.lock .python-version ./
RUN uv sync --frozen --no-install-project

COPY . .

COPY --from=frontend-build /app/frontend/dist ./frontend/dist

RUN chmod +x /app/entrypoint.sh

ENTRYPOINT ["/app/entrypoint.sh"]

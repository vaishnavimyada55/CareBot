#!/bin/sh
set -eu

ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
cd "$ROOT"

cleanup() {
  if [ -n "${AI_PID:-}" ]; then kill "$AI_PID" 2>/dev/null || true; fi
  if [ -n "${STORAGE_PID:-}" ]; then kill "$STORAGE_PID" 2>/dev/null || true; fi
  if [ -n "${OLLAMA_PID:-}" ]; then kill "$OLLAMA_PID" 2>/dev/null || true; fi
}
trap cleanup EXIT INT TERM

if ! curl -fsS http://127.0.0.1:11434/api/tags >/dev/null 2>&1; then
  ollama serve >/tmp/carebot-ollama.log 2>&1 &
  OLLAMA_PID=$!
  sleep 1
fi

python3 backend/storage_server.py &
STORAGE_PID=$!

python3 backend/ai_server.py &
AI_PID=$!

sleep 1
npm run dev

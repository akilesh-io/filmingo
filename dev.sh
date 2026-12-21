#!/usr/bin/env bash
# Run the backend (api.ruscello) and frontend (app.ruscello) together for development.
# Ctrl+C stops both. Override ports with API_PORT / NEXT_PUBLIC_API_URL.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
API_PORT="${API_PORT:-5000}"
export NEXT_PUBLIC_API_URL="${NEXT_PUBLIC_API_URL:-http://localhost:${API_PORT}}"

# Install dependencies on first run.
[[ -d "$ROOT/api.ruscello/node_modules" ]] || (cd "$ROOT/api.ruscello" && pnpm install)
[[ -d "$ROOT/app.ruscello/node_modules" ]] || (cd "$ROOT/app.ruscello" && pnpm install)

# Prefix each line of a process's output with a colored label.
prefix() {
  local label=$1 color=$2
  while IFS= read -r line; do printf '\033[%sm%-4s|\033[0m %s\n' "$color" "$label" "$line"; done
}

pids=()
cleanup() {
  trap - INT TERM EXIT
  for pid in "${pids[@]}"; do kill -- -"$pid" 2>/dev/null || kill "$pid" 2>/dev/null || true; done
  wait 2>/dev/null || true
}
trap cleanup INT TERM EXIT

# setsid puts each process in its own group so the whole tree (nodemon, next) is stopped.
setsid bash -c "cd '$ROOT/api.ruscello' && PORT=$API_PORT exec pnpm dev" \
  > >(prefix api 36) 2>&1 &
pids+=($!)
setsid bash -c "cd '$ROOT/app.ruscello' && exec pnpm dev" \
  > >(prefix web 35) 2>&1 &
pids+=($!)

# Exit (and stop the other) as soon as either process dies.
wait -n

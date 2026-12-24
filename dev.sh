#!/usr/bin/env bash
# Run the backend (api.ruscello) and frontend (app.ruscello) together for development.
# Both are reachable from other devices on your network (TV, phone, laptop) at this
# machine's LAN address, which is printed at start. Ctrl+C stops both.
#
# Overrides: LAN_IP (the address to use; "localhost" keeps everything on this machine),
# API_PORT, WEB_PORT, VITE_API_URL, CORS_ORIGINS.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
API_PORT="${API_PORT:-5000}"
WEB_PORT="${WEB_PORT:-3000}"

# The address other devices reach this machine at: the one used for the default route.
detect_lan_ip() {
  ip route get 1.1.1.1 2>/dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit } }'
}
LAN_IP="${LAN_IP:-$(detect_lan_ip)}"
LAN_IP="${LAN_IP:-localhost}"

# The browser on each device calls the API itself, so the app must be given the LAN
# address, not localhost (which would mean the TV or phone itself).
export VITE_API_URL="${VITE_API_URL:-http://${LAN_IP}:${API_PORT}}"
# The API only answers browsers on these pages (see config.js allowedOrigins).
export CORS_ORIGINS="${CORS_ORIGINS:-http://${LAN_IP}:${WEB_PORT},http://localhost:${WEB_PORT},http://127.0.0.1:${WEB_PORT}}"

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

# setsid puts each process in its own group so the whole tree (node --watch, vite) is stopped.
setsid bash -c "cd '$ROOT/api.ruscello' && PORT=$API_PORT exec pnpm dev" \
  > >(prefix api 36) 2>&1 &
pids+=($!)
# --host 0.0.0.0: listen on every network interface, not only localhost.
setsid bash -c "cd '$ROOT/app.ruscello' && exec pnpm dev --host 0.0.0.0 --port $WEB_PORT --strictPort" \
  > >(prefix web 35) 2>&1 &
pids+=($!)

printf '\n  Open Filmingo on any device on your network:  http://%s:%s\n  API:  %s\n\n' "$LAN_IP" "$WEB_PORT" "$VITE_API_URL"

# Exit (and stop the other) as soon as either process dies.
wait -n

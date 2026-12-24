# Shared by the scripts in bin/ (sourced, not run).

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BUILD_DIR="$ROOT/build"

# The address other devices reach this machine at: the source of the default route.
detect_lan_ip() {
  ip route get 1.1.1.1 2>/dev/null | awk '{ for (i = 1; i < NF; i++) if ($i == "src") { print $(i + 1); exit } }'
}

# The site the Android and webOS apps open. Set FILMINGO_URL for a real build (for example
# https://filmingo.akilesh.in); without it, the dev.sh site on this machine's network address.
default_site_url() {
  local lan_ip="${LAN_IP:-$(detect_lan_ip)}"
  echo "http://${lan_ip:-localhost}:${WEB_PORT:-3000}"
}
FILMINGO_URL="${FILMINGO_URL:-$(default_site_url)}"

# The app's version (app.ruscello/package.json), and a build number that grows with every
# commit (Android installs an update only over a lower number).
app_version() {
  node -p 'require(process.argv[1]).version' "$ROOT/app.ruscello/package.json"
}
build_number() {
  git -C "$ROOT" rev-list --count HEAD 2>/dev/null || echo 1
}

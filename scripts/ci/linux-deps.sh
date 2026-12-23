#!/usr/bin/env bash
# Install the system libraries Tauri needs on Debian or Ubuntu.
# Usage: scripts/ci/linux-deps.sh [extra apt packages...]
# Example: scripts/ci/linux-deps.sh xvfb webkit2gtk-driver
#
# Ubuntu mirrors sometimes stall for many minutes. Each apt call therefore has a
# hard time limit (APT_STEP_TIMEOUT seconds, default 300) and is retried up to
# APT_ATTEMPTS times (default 3); a stalled connection also gives up after 30 s.
# With APT_CACHE_DIR set, downloaded .deb files are kept in that folder, so CI can
# cache them (see .github/actions/linux-deps) and later runs need no downloads.
set -euo pipefail
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
STEP_TIMEOUT="${APT_STEP_TIMEOUT:-300}"
ATTEMPTS="${APT_ATTEMPTS:-3}"

APT_OPTS=(-o Acquire::Retries=3 -o Acquire::http::Timeout=30 -o Acquire::https::Timeout=30)
[ -n "${CI:-}" ] && APT_OPTS+=(-o Dpkg::Options::="--force-unsafe-io")
if [ -n "${APT_CACHE_DIR:-}" ]; then
  mkdir -p "$APT_CACHE_DIR/partial"
  # apt downloads as the _apt user when it can write the folder.
  id _apt >/dev/null 2>&1 && $SUDO chown _apt "$APT_CACHE_DIR/partial"
  APT_OPTS+=(-o Dir::Cache::Archives="$APT_CACHE_DIR" -o APT::Keep-Downloaded-Packages=true)
fi

# Run an apt command with a time limit; retry it when it fails or times out.
retry() {
  local i
  for ((i = 1; i <= ATTEMPTS; i++)); do
    if timeout --kill-after=30 "$STEP_TIMEOUT" "$@"; then return 0; fi
    echo "linux-deps: attempt $i/$ATTEMPTS failed or took over ${STEP_TIMEOUT}s: $*" >&2
    [ "$i" -lt "$ATTEMPTS" ] && sleep 10
  done
  return 1
}

PACKAGES=(libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libxdo-dev libssl-dev "$@")

# A failed index update is not fatal: the image's package lists may still do.
retry $SUDO apt-get update -q "${APT_OPTS[@]}" || echo "linux-deps: apt-get update failed; trying the install anyway" >&2
retry $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y -q --no-install-recommends "${APT_OPTS[@]}" "${PACKAGES[@]}"

if [ -n "${APT_CACHE_DIR:-}" ]; then
  # Drop .deb files the mirror no longer offers, so the cache does not grow forever.
  $SUDO apt-get autoclean -q "${APT_OPTS[@]}" >/dev/null || true
  $SUDO rm -rf "$APT_CACHE_DIR/partial" "$APT_CACHE_DIR/lock"
fi

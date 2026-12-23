#!/usr/bin/env bash
# Rust tests, installer bundle and a probe run in this system's WebView.
# Needs Node.js, Rust and (on Linux) the libraries from linux-deps.sh plus xvfb.
# Usage: bundle.sh [all|test|bundle|probe]   Default runs all three stages.
# Environment variables:
#   SKIP_INSTALL=1   Skip npm ci.
#   REPORT           Probe report path. Default: $TMPDIR/probe-report.txt
set -euo pipefail
cd "$(dirname "$0")/../.."

MODE="${1:-all}"
case "$MODE" in
  all|test|bundle|probe) ;;
  *) echo "usage: $0 [all|test|bundle|probe]" >&2; exit 2 ;;
esac

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$1"; }

if [ "$MODE" != "test" ]; then
  [ "${SKIP_INSTALL:-0}" = "1" ] || { step "npm ci"; npm ci; }
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "test" ]; then
  step "Rust tests"
  cargo test --manifest-path src-tauri/Cargo.toml
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "bundle" ]; then
  step "Build (installer bundle)"
  npx tauri build

  step "Installer sizes"
  find src-tauri/target/release/bundle -type f \( -name '*.dmg' -o -name '*.msi' -o -name '*.exe' -o -name '*.deb' -o -name '*.AppImage' -o -name '*.rpm' \) -exec ls -l {} \;
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "probe" ]; then
  step "Build probe"
  npx tauri build --no-bundle --features probe --config src-tauri/tauri.probe.conf.json

  step "Run probe (open project, traversal check, save round trip, render PDF)"
  export SAILOR_PROBE_PROJECT="$PWD/samples/project.example.json"
  export SAILOR_PROBE_REPORT="${REPORT:-${TMPDIR:-/tmp}/probe-report.txt}"
  rm -f "$SAILOR_PROBE_REPORT"
  BIN=src-tauri/target/release/sailor
  [ -f "$BIN.exe" ] && BIN="$BIN.exe"
  if [ "$(uname -s)" = "Linux" ] && [ -z "${DISPLAY:-}" ]; then
    setsid xvfb-run -a "$BIN" > /dev/null 2>&1 &
  else
    "$BIN" > /dev/null 2>&1 &
  fi
  PID=$!
  for _ in $(seq 1 60); do
    grep -qE "RENDER OK|PDF ERROR|RENDER ERROR" "$SAILOR_PROBE_REPORT" 2>/dev/null && break
    sleep 1
  done
  if [ "$(uname -s)" = "Linux" ] && [ -z "${DISPLAY:-}" ]; then
    kill -TERM -- -"$PID" 2>/dev/null || true
    for _ in $(seq 1 10); do
      kill -0 -- -"$PID" 2>/dev/null || break
      sleep 0.5
    done
    kill -KILL -- -"$PID" 2>/dev/null || true
  else
    kill "$PID" 2>/dev/null || true
  fi
  wait "$PID" 2>/dev/null || true
  echo "---- report ----"
  cat "$SAILOR_PROBE_REPORT" || true
  grep -q "RENDER OK" "$SAILOR_PROBE_REPORT"
  grep -q -- "-> 403" "$SAILOR_PROBE_REPORT"
  grep -q "SAVE OK" "$SAILOR_PROBE_REPORT"
fi

step "Bundle stage ($MODE) passed"

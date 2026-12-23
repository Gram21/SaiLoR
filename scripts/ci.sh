#!/usr/bin/env bash
#
# Continuous-integration script for SaiLoR.
#
# This is the single source of truth for "does the app build and pass its
# checks". CI providers (GitHub Actions, GitLab CI, …) should do nothing more
# than check out the code, provide a Node.js toolchain, and run this script.
# Keeping the real work here means you can run the exact same checks locally:
#
#     ./scripts/ci.sh [all|build|test]
#
# Modes:
#   all    Run every renderer check (default; same as `make ci`).
#   build  Link checks, SPA build (includes tsc -b), demo-data check and integration tests.
#   test   Unit tests with coverage thresholds.
#
# Environment variables:
#   SKIP_INSTALL=1   Skip dependency installation (deps already present).
#
set -euo pipefail

# Run from the repository root regardless of where the script is invoked from.
cd "$(dirname "$0")/.."

MODE="${1:-all}"
case "$MODE" in
  all|build|test) ;;
  *) echo "usage: $0 [all|build|test]" >&2; exit 2 ;;
esac

step() { printf '\n\033[1;34m==> %s\033[0m\n' "$1"; }

step "Node.js $(node -v) / npm $(npm -v)"

if [ "${SKIP_INSTALL:-0}" != "1" ]; then
  step "Installing dependencies (npm ci)"
  # Use a clean, lockfile-exact install when a lockfile is present; otherwise
  # fall back to a regular install so the script also works on fresh clones
  # that haven't committed a lockfile.
  if [ -f package-lock.json ]; then
    npm ci
  else
    npm install
  fi
else
  step "Skipping dependency installation (SKIP_INSTALL=1)"
fi

if [ "$MODE" = "all" ]; then
  step "Type checking (tsc -b)"
  npm run typecheck
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "build" ]; then
  step "Checking wiki links (openwiki/, user-guide/)"
  npm run check:wiki

  step "Checking project site links (site/)"
  npm run check:site
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "test" ]; then
  step "Running tests (vitest)"
  npm run test:coverage
fi

if [ "$MODE" = "all" ] || [ "$MODE" = "build" ]; then
  step "Building static SPA (tsc -b && vite build)"
  npm run build

  step "Checking the normal build holds no demo data"
  if grep -rq "KeimKaplan2026_ICSEBoF" dist; then
    echo "dist/ contains demo data: guard it with DEMO_MODE outside try blocks." >&2
    exit 1
  fi

  step "Running integration tests (src/test/integration/)"
  npm run test:integration
fi

step "CI passed ✔"

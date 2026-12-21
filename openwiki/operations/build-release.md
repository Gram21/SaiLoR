---
type: "Reference"
title: "Build, CI, and Release"
description: "CI/CD runbook for SaiLoR: repo-local, locally reproducible build and check scripts behind ci.yml, the release pipeline with signed updater feed and Zenodo archive, and the weekly update-dependencies workflow (REQ-PLT-470)."
tags: [ci, release, github-actions, dependency-updates, tauri]
openwiki_generated: true
sources:
  - id: openwiki-source-164e2da859b5277df81c7d94
    resource: repo://.github/workflows/ci.yml
  - id: openwiki-source-b7aa8518c713a86013b034d8
    resource: repo://.github/workflows/docs-links.yml
  - id: openwiki-source-6d3ac2bdfb0e76882a670989
    resource: repo://.github/workflows/openwiki.yml
  - id: openwiki-source-5f219f204b3e870beec929d9
    resource: repo://.github/workflows/pages.yml
  - id: openwiki-source-4d1d392666be6dfdd7a91a2e
    resource: repo://.github/workflows/release.yml
  - id: openwiki-source-b1eed8badb7e60418dbf126b
    resource: repo://.github/workflows/technical-report.yml
  - id: openwiki-source-d3117a4ed9243c747d8a93cf
    resource: repo://.github/workflows/update-dependencies.yml
  - id: openwiki-source-794b8a6d2fa178d64fce49a3
    resource: repo://.github/workflows/wiki-import.yml
  - id: openwiki-source-a7a8965ff53d3530162adf6d
    resource: repo://.github/workflows/wiki-publish.yml
  - id: openwiki-source-0c106052b3286e779bed85e7
    resource: repo://docker-compose.dev.yml
  - id: openwiki-source-30fe91f795b085eaf5406186
    resource: repo://Dockerfile.tauri-linux
  - id: openwiki-source-527fe595aff2b2aa080c00bc
    resource: repo://docs/requirements/platform.md
  - id: openwiki-source-012f2c78e3b1446dfc35803f
    resource: repo://Makefile
  - id: openwiki-source-5b54a58d1b51cd490b0e7162
    resource: repo://package.json
  - id: openwiki-source-598cc3bcd40bc40dcd82c5d7
    resource: repo://scripts/check-dependency-update.mjs
  - id: openwiki-source-0744bbc5adcd6bd563690bde
    resource: repo://scripts/ci.sh
  - id: openwiki-source-c25c57379095b0ad9fe628fd
    resource: repo://scripts/ci/audit.sh
  - id: openwiki-source-385ee36fdde9cea63f7a3a74
    resource: repo://scripts/ci/bundle.sh
  - id: openwiki-source-93970a60348fdc64257df21f
    resource: repo://scripts/ci/e2e.sh
  - id: openwiki-source-4ae3260eae5ffa2dca38bd63
    resource: repo://scripts/ci/lint.sh
  - id: openwiki-source-2f6e34c116f239a0a80c7cae
    resource: repo://scripts/ci/pages.sh
  - id: openwiki-source-077153b983b1577a39b3d8da
    resource: repo://scripts/ci/rust.sh
  - id: openwiki-source-2e4a8f2a59cf3f4131dc22cf
    resource: repo://scripts/ci/sbom.sh
  - id: openwiki-source-e4c00e241f6100d7a6d18a3a
    resource: repo://scripts/ci/trace.sh
  - id: openwiki-source-ca67060e890937010b96de80
    resource: repo://src-tauri/Cargo.toml
  - id: openwiki-source-0abfee918aaf0d7e3ea712fc
    resource: repo://src-tauri/tauri.conf.json
  - id: openwiki-source-0f89b6f9b7d0d7dbcdbcf75e
    resource: repo://src-tauri/tauri.probe.conf.json
  - id: openwiki-source-e21deef9fc8d5382b74674ba
    resource: repo://src-tauri/tauri.release.conf.json
  - id: openwiki-source-0a9f62ae00b49be8c89533ce
    resource: repo://src/ci/updateDependencies.test.ts
  - id: openwiki-source-5e1b077422a94ae165e88e4e
    resource: repo://vite.config.ts
  - id: openwiki-source-742c2ed7fe09ab88b9fb143a
    resource: repo://vite.probe.config.ts
generated: { by: "openwiki/0.11.0", at: "2026-12-21T13:38:31.238Z" }
verified:
  - by: openwiki/0.11.0
    at: 2026-12-21T13:38:31.238Z
---


# Build, CI, and Release

SaiLoR 2.x is a Tauri app: a Vite/React renderer in `src/` plus a Rust shell in
`src-tauri/`. The build machinery follows the same split: the real work lives
in repo-local scripts and `Makefile` targets that run identically locally and on
any CI provider, while the GitHub Actions workflows only supply runners,
matrices, and provider-specific glue (artifact upload, scheduled triggers, wiki
mirroring). The previous Electron-era pipeline (`scripts/build-electron.sh`,
`sign-release.cjs`, `afterPack.cjs`, `Dockerfile.electron`, and the
electron-builder section of `package.json`) is gone; the Electron→Tauri
migration notes live in `docs/tauri-migration.md`.

```mermaid
flowchart TD
  PR["push to main/release or pull request"] --> CI["ci.yml"]
  CI --> CiSh["build job: scripts/ci.sh<br/>install → typecheck → check:wiki → check:site<br/>→ vitest coverage → integration → vite build<br/>→ demo-data guard"]
  CI --> Rust["rust job: cargo fmt --check<br/>+ clippy -D warnings"]
  CI --> TBuild["tauri-build matrix<br/>6 OS: cargo test + tauri build<br/>+ probe build and run"]
  CI --> TE2E["tauri-e2e (ubuntu, windows)<br/>tauri-driver + node --test e2e"]
  Weekly["Tuesdays 03:23 UTC or manual"] --> DepUp["update-dependencies.yml"]
  DepUp --> DepPr["PR on the dependency-update branch"]
  DepPr --> CI
  Tag["push of a v* tag"] --> Rel["release.yml"]
  Rel --> Draft["release job: preflight checks<br/>+ draft release"]
  Draft --> Matrix["build matrix: 5 targets<br/>tauri-action + release config"]
  Matrix --> Feed["latest.json updater feed<br/>signed with TAURI_SIGNING_PRIVATE_KEY"]
  Pub["release published"] --> Zenodo["zenodo job: archive on Zenodo"]
```

*Build, CI, and release flow. CI runs on every push/PR; the weekly dependency
workflow routes its result through a PR back into CI; a `v*` tag builds
installers and a signed updater feed into a draft release, which is archived on
Zenodo when published.*

## Build pipeline

### What a build produces

The renderer is a plain Vite SPA. `npm run build` is `tsc -b && vite build`
and emits `dist/` (with `base: './'` and `__APP_VERSION__` injected from
`package.json`, which stays the single source of truth for the version —
`src-tauri/tauri.conf.json` reads `"version": "../package.json"`). The default
`vite.config.ts` also defines the unit-test config: jsdom environment,
`src/**/*.test.{ts,tsx}`, excluding `*.integration.test.*` so `npm test` stays a
fast per-PR gate; the integration suite runs separately via
`npm run test:integration` (`vitest.integration.config.ts`).

The desktop build is `npx tauri build`. Tauri compiles the Rust shell
(`src-tauri/`, crate `sailor`) with the release profile, bundles `dist/` (the
`beforeBuildCommand: npm run build` rebuilds the renderer first), and emits
installer bundles per host OS into `src-tauri/target/release/bundle/` (dmg,
nsis/exe, AppImage, deb, rpm). `package.json` keeps only plain npm scripts —
there is no electron-builder section anymore.

### Tauri config variants

- **`src-tauri/tauri.conf.json`** — the base config: product name `SaiLoR`,
  identifier `io.github.gram21.sailor`, `frontendDist: ../dist`,
  `bundle.targets: "all"`, macOS minimum system version 15.0, and the updater
  plugin pointing at
  `https://github.com/Gram21/SaiLoR/releases/latest/download/latest.json` with
  its embedded `pubkey` and `requireSignedVersion: true`. Windows main and the
  renderer talk to the shell as described in
  [Tauri Shell](tauri-shell.md).
- **`src-tauri/tauri.release.conf.json`** — merged over the base for release
  builds: restricts `bundle.targets` to `app, dmg, nsis, appimage, deb, rpm` and
  sets `createUpdaterArtifacts: true`, which is what produces the signed
  `latest.json` feed and `.sig` files from `TAURI_SIGNING_PRIVATE_KEY`.
- **`src-tauri/tauri.probe.conf.json`** — the CI probe variant: swaps the
  frontend build to `vite.probe.config.ts` (root `e2e/`, `outDir: ../dist-probe`,
  port 5199) so the probe binary embeds the e2e page instead of the real app.

The `probe` cargo feature (`[features] probe = []` in `src-tauri/Cargo.toml`,
commented "Never in a release build") adds the `probe_auto`/`probe_report`
commands the CI probe and e2e tests drive; it is deliberately absent from
release builds.

The release profile is size-optimized: `opt-level = "s"`, `lto = true`,
`strip = true`, `codegen-units = 1`, `panic = "abort"`.

### Makefile targets

Local repro goes through the `Makefile` (run `make` for the target list):

| Target | What it does |
|---|---|
| `make setup` | `scripts/setup.sh` (macOS/Linux) or `scripts/setup.ps1` (Windows): checks Xcode CLT / build tools, Node ≥ 22, Rust, and the Tauri system libraries (webkit2gtk, libxdo, appindicator, librsvg, …). Every install step asks first. |
| `make install` | `npm ci` |
| `make dev` | `npx tauri dev` (hot reload; renderer dev server on the fixed port 5173 from `devUrl`) |
| `make web` | `npm run dev` (renderer in a browser only) |
| `make build` | `npx tauri build` — release installer for this OS |
| `make build-debug` | `npx tauri build --debug --no-bundle` — debug app, no installers |
| `make probe` | `npx tauri build --no-bundle --features probe --config src-tauri/tauri.probe.conf.json` |
| `make check` | `typecheck lint test` (TS typecheck, `cargo fmt --check` + clippy `-D warnings`, JS + Rust unit tests) |
| `make test-integration` | `npm run test:integration` |
| `make ci`, `ci-rust`, `ci-bundle`, `ci-e2e`, `ci-trace` | the CI jobs locally: `scripts/ci.sh`, `scripts/ci/rust.sh`, `scripts/ci/bundle.sh`, `scripts/ci/e2e.sh` (needs `tauri-driver`), `scripts/ci/trace.sh`; `make ci-all` runs the subset that works on this OS |
| `make ci-pages` | `scripts/ci/pages.sh` — website and demo into `_site/` |
| `make clean` | removes `dist/`, `dist-probe/`, `cargo clean` |
| `make report` | `make -C technical-report` (the PDF) |
| `make docker-linux` | Linux bundles in Docker (below) |

Not a Make target but a manual job: `npm run test:mutation` (Stryker, over
`src/model/**` and `src/llm/cost.ts`/`parse.ts`) is too slow for CI gates and
runs by hand via the `mutation.yml` workflow (`workflow_dispatch` only), which
uploads the HTML report from `.cache/stryker/` — see
[Testing Strategy](../testing.md).

Installers land in `src-tauri/target/release/bundle/` (`bundle/dmg`,
`bundle/macos`, `bundle/nsis`, `bundle/appimage`, `bundle/deb`, `bundle/rpm`).

## CI: `.github/workflows/ci.yml`

One workflow for everything that checks code; release and report workflows
stay separate. Triggers: push to `main` and to `release/**`, every pull
request, and `workflow_dispatch` — all with a `paths-ignore` list (`technical-report/**`, `openwiki/**`,
`user-guide/**`, `docs/screenshots/**`, `docs/building.md`, `README.md`), so
report and documentation changes don't rebuild the app. The light
`.github/workflows/docs-links.yml` workflow checks the wiki and user-guide
links for those documentation-only changes. There is deliberately no
push-on-every-branch trigger: a branch with an open PR would build twice per
push. A `concurrency` group on `${{ github.workflow }}-${{ github.ref }}` with
`cancel-in-progress: true` keeps only the newest commit per ref.

Eight jobs. The workflow header names the script of every job that wraps one
(`scripts/ci.sh`, `rust.sh`, `lint.sh`, `trace.sh`, `bundle.sh`, `e2e.sh`;
audit and cargo-audit both run `scripts/ci/audit.sh`, with `npm` or `cargo`) so
each job can be reproduced locally: a failing job can be run on a developer
machine, not only re-read from the YAML. The `Makefile` mirrors the same
scripts
(`make ci` = `scripts/ci.sh`, `make ci-rust`, `make ci-bundle`, `make ci-e2e`,
`make ci-trace`; `make ci-all` runs the jobs that work on the current OS), and
CI's `lint` job (below) keeps every workflow in the repo actionlint-clean.

- **`build`** (ubuntu-latest, Node 24) runs `scripts/ci.sh` — the
  provider-agnostic single source of truth ("does the app build and pass its
  checks"). It runs from the repo root under `set -euo pipefail` and executes,
  in order: install (`npm ci`, or `npm install` on a lockfile-less fresh clone;
  skippable with `SKIP_INSTALL=1`), typecheck (`tsc -b`), the wiki-link
  check (`npm run check:wiki`), the project site link check
  (`npm run check:site`), `npm run test:coverage` (unit tests with coverage),
  `npm run test:integration`, the SPA build (`npm run build`), and a guard that
  fails when `dist/` holds the demo data (`KeimKaplan2026_ICSEBoF` — demo
  branches only survive a normal build when folded away outside `try` blocks).
  Unlike the Electron era, integration tests run in the main script too.
- **`rust`** (ubuntu-latest) lints the shell: installs the Tauri system
  libraries via `scripts/ci/linux-deps.sh`, then `cargo fmt --check` and
  `cargo clippy --all-targets --all-features -- -D warnings`
  (`scripts/ci/rust.sh`). Rust *tests* don't run here — they run per OS
  in `tauri-build`.
- **`lint`** runs `scripts/ci/lint.sh` — actionlint on the workflows, shellcheck
  on the scripts (`scripts/*.sh`, `scripts/ci/*.sh`, `docker/*.sh`), and
  hadolint on the Dockerfiles (`Dockerfile.tauri-linux`,
  `Dockerfile.tauri-linux-gui`); the two tool binaries (actionlint 1.7.7,
  hadolint 2.12.0) are downloaded with pinned SHA-256 sums in the job itself.
- **`audit`** runs `scripts/ci/audit.sh npm` — `npm audit --omit=dev
  --audit-level=high` over production dependencies.
- **`cargo-audit`** installs `cargo-audit@0.22.2` and `cargo-cyclonedx@0.5.9`
  via the taiki-e install action, runs `scripts/ci/audit.sh cargo` (`cargo
  audit` against `src-tauri/Cargo.lock`) and then **dry-runs the release SBOM
  script** (`scripts/ci/sbom.sh` into `$RUNNER_TEMP/sbom`) so a broken SBOM step
  shows up on every PR instead of during a release.
- **`trace`** runs `scripts/ci/trace.sh` (OpenFastTrace requirement-link
  check — see [Testing Strategy](../testing.md)) and uploads the report
  as a `trace-report` artifact even on failure.
- **`tauri-build`** — a `fail-fast: false` matrix over
  `macos-15, macos-26, windows-latest, ubuntu-22.04, ubuntu-24.04, ubuntu-24.04-arm`. Each runner
  installs the Linux Tauri libraries when applicable, runs
  `cargo test --manifest-path src-tauri/Cargo.toml`, builds the real installer
  bundle (`npx tauri build`) and reports installer sizes, then builds the probe
  (`--no-bundle --features probe --config src-tauri/tauri.probe.conf.json`) and
  **runs it** (`scripts/ci/bundle.sh`): with `SAILOR_PROBE_PROJECT` pointing at
  `samples/project.example.json` and the report at
  `SAILOR_PROBE_REPORT`, it waits up to 60 s for a `RENDER OK | PDF ERROR |
  RENDER ERROR` line and then asserts the report contains `RENDER OK`, the
  `-> 403` traversal check and a `SAVE OK` round trip. On Ubuntu the headless
  WebView runs under `xvfb-run -a`. The report is uploaded as a `probe-report-<os>` artifact even
  on failure.
- **`tauri-e2e`** — `fail-fast: false` over `ubuntu-24.04` and
  `windows-latest` (tauri-driver has no macOS support). It installs
  `tauri-driver --locked` and, on Windows, downloads a matching `msedgedriver`
  for the installed WebView2 version by reading the EdgeUpdate registry key and
  prepends it to `PATH`. It rebuilds the probe binary (`scripts/ci/e2e.sh
  build`) and runs the test — `scripts/ci/e2e.sh test` on Linux (under
  `xvfb-run -a`), i.e. `node --test e2e/probe.test.mjs`; on Windows
  via gsudo at **medium integrity** (`sudo --integrity Medium`), because
  WebView2 ignores the driver's
  `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` in the runner's elevated process, and
  with `icacls` granting Everyone full access to the workspace so the
  medium-integrity process can read it.

## Dependency updates: `.github/workflows/update-dependencies.yml` (REQ-PLT-470)

A weekly bot raises the dependency versions and asks for human review only when
the result still passes the checks. Triggers: `workflow_dispatch` plus a cron
on **Tuesdays 03:23 UTC**. The workflow-level permission is `contents: read`
and a non-cancelling `concurrency: update-dependencies` group keeps overlapping
runs from clobbering each other. The repository setting "Allow GitHub Actions
to create and approve pull requests" must be on, and the workflow uses
`GITHUB_TOKEN`, not a PAT.

```mermaid
flowchart TD
  Trig["Tuesdays 03:23 UTC cron or manual dispatch"] --> Upd["update job: runs package code with a read-only token"]
  Upd --> A1["attempt 1: every npm update plus cargo update"]
  A1 --> V1{"scripts/ci.sh, npm audit, fmt, clippy, cargo test all pass?"}
  V1 -- yes --> Keep["copy package.json, package-lock.json, Cargo.lock to the dependency-update artifact"]
  V1 -- no --> A2["attempt 2: npm minor and patch, plus cargo update"]
  A2 --> V2{"checks pass?"}
  V2 -- yes --> Keep
  V2 -- no --> A3["attempt 3: npm minor and patch only, Cargo.lock untouched"]
  A3 --> V3{"checks pass?"}
  V3 -- yes --> Keep
  V3 -- no --> Revert["revert the three files and warn: no dependency update passed the checks"]
  Keep --> Pub["publish job: never runs package code, only job with write permissions"]
  Pub --> Chk["check-dependency-update.mjs accepts version changes only"]
  Chk --> PR["force-push dependency-update, open PR, dispatch ci.yml on the branch"]
```

*The weekly dependency-update ladder: three attempts with shrinking scope; a
pass survives only if the full check set (CI script, npm audit, Rust fmt,
clippy, tests) passes, and the publish job gates the artifact on the
version-only check before opening the PR.*

### The `update` job

The update job (60-minute timeout) runs package code, so it holds no
credentials: it checks out with `persist-credentials: false` under the
workflow's read-only token, installs Node 24 plus the Linux Tauri libraries and
a stable Rust toolchain with clippy and rustfmt, then defines

```
verify() {
  ./scripts/ci.sh &&            # typecheck, wiki/site links, tests, build
    scripts/ci/audit.sh npm &&  # npm audit --omit=dev --audit-level=high
    scripts/ci/rust.sh &&       # cargo fmt --check + clippy -D warnings
    cargo test --manifest-path src-tauri/Cargo.toml
}
```

Every attempt starts by reverting the three artifact files (`package.json`,
`package-lock.json`, `src-tauri/Cargo.lock`) and then, in three passes:

1. **every npm update including majors, plus `cargo update`** —
   `npm-check-updates@23.1.0 --cooldown 7 -u` picks the versions and
   `npm install --before <exactly seven days ago>` stops the lockfile from
   resolving anything newer, so npm ends on versions that have been published
   for at least seven days; `cargo update --manifest-path src-tauri/Cargo.toml`
   takes the newest compatible crates (Cargo has no age or cooldown option).
2. **npm minor and patch only, plus `cargo update`** — taken when at least one
   major npm update breaks the checks.
3. **npm minor and patch only, without touching Cargo.lock** — taken when the
   Cargo.lock update itself breaks the checks.

If none passes, the three files are reverted and the run emits a
`::warning::` ("no dependency update passed the checks; nothing was changed").
A pass that left the tree unchanged produces no artifact and the run ends
without a PR. A changed tree is copied to a scratch directory and uploaded as
the `dependency-update` artifact holding exactly the three files.

### The `publish` job and the version-only check

The update job executed package code, so everything it produced is treated as
untrusted input. The `publish` job is the trust boundary and the only job with
write permissions (`contents: write`, `pull-requests: write`, `actions: write`):

- It downloads the artifact into its own scratch directory
  (`$RUNNER_TEMP/artifact`), *never* over the workspace, and refuses anything
  but exactly `package.json`, `package-lock.json`, `Cargo.lock`; only those
  three files are copied into the checkout.
- Before pushing anything it runs `node
  scripts/check-dependency-update.mjs` — from the repository, not from the
  artifact — which parses the files and allows **version changes only**:
  - `package.json`: the dependency groups (`dependencies`,
    `devDependencies`, `optionalDependencies`, `peerDependencies`) must keep
    the same package list with plain semver range specs (no git, URL, file or
    tag specs), and everything outside those groups must be unchanged;
  - `package-lock.json`: every entry must resolve from the npm registry, the
    tarball URL must belong to the package the lockfile names, every entry
    needs a `sha512` integrity hash, linked/bundled dependencies are refused,
    and the top-level lock fields are restricted to
    `name/version/lockfileVersion/requires/packages`;
  - `src-tauri/Cargo.lock`: every package with a source must come from
    crates.io and carry a 64-hex checksum (local path packages without a
    source are fine).

  Any violation exits with a `::error::` annotation instead of a PR.
- It then rebuilds the `dependency-update` branch from the default branch
  (`git switch -C`), commits the three files as `github-actions[bot]`,
  force-pushes, opens the PR titled "chore: update dependencies" against the
  default branch if none is open, and **explicitly dispatches CI on the
  branch** with `gh workflow run ci.yml --ref dependency-update` — necessary
  because pushes made with `GITHUB_TOKEN` start no workflows. The full CI
  (per-OS Tauri builds, e2e, trace, audits) therefore runs on the PR head
  commit before anyone merges.

### The guard's test and the requirement

[src/ci/updateDependencies.test.ts](../../src/ci/updateDependencies.test.ts) is
tagged `[utest->req~plt-470~1]` and exercises
`scripts/check-dependency-update.mjs` in a temporary git repo built from the
repository's real `package.json`, `package-lock.json` and `Cargo.lock`: it
accepts the repository's files and a plain version bump, and refuses a
`github:` dependency spec, a `package.json` change beyond versions (an added
`postinstall` script), and a `Cargo.lock` crate from a non-crates.io source.
It also asserts the workflow still contains `gh workflow run ci.yml --ref
dependency-update`, so the CI dispatch cannot silently disappear. The test is
described alongside the other CI guards in
[Testing Strategy](../testing.md); REQ-PLT-470 in
`docs/requirements/platform.md` records the requirement (Non-functional:
Maintainability, Security) whose status notes the workflow itself has not run
on GitHub yet — the tests cover the version-only check.

## Release: `.github/workflows/release.yml`

Triggers: push of a `v*` tag, `workflow_dispatch`, and `release: [published]`.
It has `permissions: contents: write` and a non-cancelling concurrency group.
The jobs:

1. **`release`** (skipped when the event itself is a release publication; runs
   in the `release` environment) — the
   preflight and draft step. It checks that the pushed tag matches
   `v<version>` from `package.json`, that `plugins.updater.pubkey` in
   `tauri.conf.json` is no longer the `REPLACE_` placeholder, and that the
   `TAURI_SIGNING_PRIVATE_KEY` secret is set. It then finds or creates a
   **draft** GitHub release for the tag (titled `SaiLoR <version>`), refusing
   if the release is already published. The draft's notes are a placeholder
   ("TODO: replace this text before you publish the draft") that the
   maintainer replaces with the real release notes before publishing.
2. **`build`** (`needs: release`, `fail-fast: false`) — a five-target matrix:
   `macos-15` × `aarch64-apple-darwin`, `macos-15` × `x86_64-apple-darwin`,
   `windows-latest` × `x86_64-pc-windows-msvc`, `ubuntu-22.04` ×
   `x86_64-unknown-linux-gnu`, `ubuntu-22.04-arm` × `aarch64-unknown-linux-gnu`. Each runner optionally sets up macOS
   signing/notarization (`APPLE_SIGNING_IDENTITY` defaults to `-` for ad-hoc
   signing; empty `APPLE_*` secrets are deliberately not exported because an
   empty value makes the bundler attempt and fail signing) and optional Windows
   Authenticode signing (writing a `tauri.windows.conf.json` overlay with the
   certificate thumbprint, sha-256 digest and a DigiCert timestamp URL only
   when `WINDOWS_CERTIFICATE` is set). It then runs
   `tauri-apps/tauri-action@v1` with `--target <matrix target> --config
   src-tauri/tauri.release.conf.json`, passing
   `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)` and the draft `releaseId`, so the
   updater artifacts (`latest.json`, per-platform `.sig` files, installers) are
   **signed with the Tauri updater key and attached to the draft release** —
   not a separate Ed25519 scheme as in the Electron era.
   With `uploadUpdaterJson: false`, tauri-action uploads only the signed
   `.sig` files; the feed itself is assembled later by `latest-json`, so the
   concurrent builds never rewrite `latest.json` under each other. Each build
   job then reads its own `.sig` back from the release, matches it against the
   uploaded signatures to identify its asset, and uploads a workflow artifact
   `latest-<platform>.json` fragment (platform, signature, download URL) that
   never touches the release directly.
3. **`latest-json`** (`needs: release, build`) — this job merges all
   fragments into one `latest.json` with `jq`, asserts it lists all five
   platforms (`darwin-aarch64`, `darwin-x86_64`, `windows-x86_64`,
   `linux-x86_64`, `linux-aarch64`), and uploads it to the draft. Merging in
   one job after all builds finish avoids the race of concurrent builds each
   rewriting the feed.
4. **`checksums`** (`needs: release, latest-json`) — downloads the draft's
   assets, generates CycloneDX SBOMs (`scripts/ci/sbom.sh` → `sbom-npm.cdx.json`
   and `sbom-rust.cdx.json`) and `SHA256SUMS.txt`, uploads them, and attests
   build provenance for the assets (`id-token: write` and `attestations:
   write` permissions, so `gh attestation verify` works on them). The
   SBOMs and checksums exist for manual installs (`.deb`, `.rpm`, the first
   2.x install); the updater still verifies its own minisign signatures.
5. **`zenodo`** (only on a published release) — archives the release on Zenodo
   as a new version of the existing record (concept recid `23804729`, shared
   concept DOI): a `git archive` source zip plus every release asset, with the
   GitHub release notes rendered to markdown as the description, GPL-3.0-only
   license, and an `isIdenticalTo` related identifier. New versions start from
   the previous version's files (which are deleted and replaced), and publishing
   on Zenodo is permanent. Zenodo can answer a call with a 504 although the work
   went through, so the job retries the new-version call three times and then
   reuses an existing unpublished draft of the concept record. It also retries
   the publish call three times and reads the record state after each attempt;
   state `done` counts as published.

The updater flow at runtime is covered by
[Tauri Shell](tauri-shell.md) and the `plugins.updater`
config above: the app fetches `latest.json`, whose signatures were produced at
release time by `createUpdaterArtifacts`, and the updater verifies them against
the baked-in `pubkey` (`requireSignedVersion: true`).

```mermaid
sequenceDiagram
  participant Dev as Maintainer
  participant GH as GitHub Actions
  participant Rel as Draft Release
  participant Zen as Zenodo

  Dev->>GH: push tag v*
  GH->>GH: preflight: tag = package.json version, pubkey set, signing secret
  GH->>Rel: find or create draft (placeholder notes to replace before publishing)
  par 5 targets
    GH->>GH: tauri-action build, release config, updater artifacts signed
    GH->>Rel: attach installers and .sig files
    GH->>GH: upload latest-<platform>.json fragment artifact
  end
  GH->>Rel: latest-json: merge fragments, all 5 platforms present
  GH->>Rel: checksums: SBOMs, SHA256SUMS, provenance attestation
  Dev->>Rel: publish draft
  Rel->>Zen: zenodo job: new version of concept record (source zip + assets)
```

*Release flow: a tag produces a complete, signed, verified draft; publishing it
triggers the Zenodo archive.*

## Linux Docker build

For building Linux bundles without installing Node or Rust locally:

```
make docker-linux
# = docker compose -f docker-compose.dev.yml run --rm --build tauri-linux
```

`Dockerfile.tauri-linux` is a **Ubuntu 22.04 build image — deliberately the
same as the release runner so the AppImage runs against older glibc**. It
installs the build tools plus the Tauri system libraries (webkit2gtk 4.1,
libxdo, appindicator, librsvg), Node 22 from nodesource, Rust via rustup, and
`APPIMAGE_EXTRACT_AND_RUN=1`, then defaults to
`npm ci && npx tauri build --config src-tauri/tauri.conf.json
--bundles appimage,deb,rpm`.

`docker-compose.dev.yml` bind-mounts the source at `.:/app` (a named volume
shadows `/app/node_modules`, and `tauri-target` carries `src-tauri/target`), so
the image carries only toolchain and the checkout supplies the code; the
resulting bundles appear in `./src-tauri/target/release/bundle/` on the host.
The container's `CMD` can be overridden for other tasks
(`... run --rm tauri-linux <command>`).

## Pages workflow: `.github/workflows/pages.yml`

Publishes the project website (`site/`) and the online demo under `/demo/` to
GitHub Pages. It runs on a push to `main` and on `workflow_dispatch`. A `concurrency` group named
`pages` never cancels a deployment in progress. The `build` job runs
`npm ci` and `scripts/ci/pages.sh`, which runs `npm run build:demo`, copies
`site/` and `dist-demo/` into `_site/` and checks the links with
`scripts/check-site-links.js`. The `deploy` job then uploads `_site` and
deploys it with `actions/deploy-pages`. `make ci-pages` runs the same build
locally. The demo itself is described in
[Demo and Site](demo-and-site.md).

## Technical report workflow

`.github/workflows/technical-report.yml` builds the PDF (`technical-report/`,
an `IEEEtran` conference-mode LaTeX report described in
[technical-report/README.md](../../technical-report/README.md)) on pushes to
`main` and on PRs touching `technical-report/**`, `user-guide/screenshots/**`, or the
workflow itself, plus `workflow_dispatch`. It runs `xu-cheng/latex-action@v4.1.0`
with `latexmk`/pdflatex (`-jobname=SaiLoR-technical-report`) on `main.tex` and
uploads `SaiLoR-technical-report.pdf` as an artifact. Because CI ignores
`technical-report/**`, this is the only CI that reacts to report edits; `make
report` reproduces it locally (`make -C technical-report`).

## OpenWiki workflows

One generator workflow keeps the wiki fresh; two mirroring workflows keep
`openwiki/`/`user-guide/` in sync with the GitHub wiki.

### Generation

- **`openwiki.yml`** — the thin weekly refresh: a Monday 06:00 UTC cron (plus
  `workflow_dispatch`) that delegates entirely to the shared reusable workflow
  `ardoco/actions/.github/workflows/openwiki.yml@main`, passing only the
  `OPENROUTER_API_KEY` secret. The generation logic lives in that shared
  workflow, not in this repo.

### Mirroring (publish ↔ import)

- **`wiki-publish.yml`** (*Publish openwiki → Wiki*) triggers on pushes to
  `main` under `openwiki/**`, `user-guide/**`, `.github/wiki-assets/**`, or the
  workflow file itself, plus `workflow_dispatch`. It clones `SaiLoR.wiki.git`
  and stages a combined layout: `Home.md` (from `.github/wiki-assets/`,
  verbatim), `Development.md` (from `openwiki/Home.md`, renamed to free the
  wiki's own Home slot), the rest of `openwiki/*.md` flat at the wiki root,
  section pages flattened under `Section-Page` names
  (`Operations-Build-Release`, …), `user-guide/*.md` renamed to `Guide-*` with
  `screenshots/` flattened alongside, and a global `_Sidebar.md`/`_Footer.md`
  assembled from `.github/wiki-assets/` plus user-guide fragments wrapped in
  `<!-- wiki-sync:NAME:start/end -->` markers. It strips OKF frontmatter,
  rewrites cross-links (`.md` → extensionless wiki URLs, `Home` → `Development`
  in the sidebar, `../README.md` → absolute GitHub URLs in the user guide), and
  `rsync --delete`s the wiki, committing as `github-actions[bot]` with a
  `[wiki-sync]` marker. `index.md` and `INSTRUCTIONS.md` are deliberately
  excluded.
- **`wiki-import.yml`** (*Import Wiki → openwiki*) is the reverse: `gollum`
  events (a wiki page edit) and `workflow_dispatch`. It maps each published
  piece back to its repo source — `Home.md` is dropped if it still carries the
  `<!-- wiki-sync:auto-home -->` marker (the untouched published template),
  `Development.md` → `openwiki/Home.md`, `Section-Page` → `openwiki/<section>/<page>.md`
  (reversing name flattening and link rewrites), `Guide-*` → `user-guide/<src>.md`,
  sidebar/footer fragments → `.github/wiki-assets/` — then `rsync --delete
  --include '*.md' --exclude '*'` mirrors the remaining pages into `openwiki/`,
  committing to `main` with `[wiki-sync]`.

### Loop prevention

Publish and import would otherwise form a loop (publish → wiki `gollum` →
import → commit to `main` → `openwiki/**` push → publish → …). Three
independent layers break it:

1. **Concurrency** — both mirror workflows share `concurrency: group:
   wiki-sync` with `cancel-in-progress: false`, so the two directions never run
   at the same time (a half-finished mirror is worse than a slow one).
2. **Commit-message guard** — `wiki-publish.yml` skips when the triggering
   commit message contains `[wiki-sync]` (the marker import's commits carry), so
   it never re-publishes a commit the import workflow itself created.
3. **Sender guard** — `wiki-import.yml` runs only when
   `github.event_name == 'workflow_dispatch'` or
   `github.event.sender.login != 'github-actions[bot]'` (the identity publish
   commits as), so it ignores wiki writes made by the publish workflow itself.

Together these mean each direction only reacts to *human*-originated changes on
the other side.

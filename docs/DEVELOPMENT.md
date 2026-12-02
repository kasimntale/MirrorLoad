# Development setup

This page is for building from source. For the installed Windows candidate, use
the [beta tester guide](WINDOWS-BETA.md). See the
[release requirements](RELEASING.md) for packaging and [progress](PROGRESS.md)
for current authorization and verified results. Reporting uses
the existing Node SQLite runtime and platform native export dialogs. Linux file
selection needs an existing Zenity installation. See [Phase 6](PHASE-6-IMPLEMENTATION.md).
Read [the performance guide](PHASE-5-IMPLEMENTATION.md) before
opt-in benchmarks. Keep builds and measurements separate, use only the owned local
fixture, and preserve rejected tiers and failed attempts in the evidence.

## Desktop entry points

The native commands below include Independent User, Master Mirror and Guided
Independent modes.
Open New Test and select Use local fixture to start the bundled target without
another terminal or installed server. Closing the app stops both target and engine.
The HTTP-only workflow, external authorization document and limits are in
[PHASE-2-IMPLEMENTATION.md](PHASE-2-IMPLEMENTATION.md). Master Mirror Mode is implemented separately; see the Phase 3 section below.

## Native toolchain and commands

Use Node 24 (`>=24.15.0 <25`), Go 1.27.4 and Rust 1.99.1 (pinned by the
repository toolchain file). Use [Go's official installer](https://go.dev/doc/install),
[official rustup](https://rust-lang.org/tools/install/) and the platform-specific
[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/). Windows needs
MSVC Build Tools with Desktop development with C++, Windows SDK and WebView2;
macOS needs Apple command-line tools, and Linux needs WebKitGTK 4.1 development
libraries and the prerequisites listed by Tauri. No full Visual Studio IDE,
Docker, WSL or remote database is required.

On this development host the approved Go/Rust/MSVC installations are complete.
Verify new environments with `node --version`, `npm --version`, `go version`,
`rustc --version`, `cargo --version` and `rustup show`. Restart an old terminal
after installation; do not reinstall tools merely because its PATH is stale.

From the repository root:

```sh
npm ci
npm run check:docs
npm run typecheck
npm test
npm run coordinator:test
npm run desktop:dev
```

The desktop script builds the Go sidecar before starting Tauri and Vite. For a
standalone frontend preview run `npm run dev`; native features then explicitly
report unavailable. To produce the native executable use `npm run desktop:build`.
This is a no-bundle build; keep its coordinator executable beside the release
application. `npm run desktop:build -- --debug` selects a faster native debug build
with the frontend embedded. The unsigned optimized Windows x64 installer uses
the separate staging and release-build scripts. See [TESTING.md](TESTING.md)
for the complete verification sequence and [COMMUNICATION.md](COMMUNICATION.md)
for standalone coordinator use.

Settings live in Tauri's per-user config directory under `org.mirrorload.desktop`.
Malformed settings are preserved and reported: repair or move the file before
retrying. Permission errors require restoring access to that directory. A missing
coordinator requires rerunning `npm run coordinator:build`; a crashed coordinator
is reported and requires restarting the app. Never put bootstrap tokens in logs.
On low-memory machines set `CARGO_BUILD_JOBS=1` in the build environment; the first
native dependency compilation can be expensive. Incremental builds reuse Cargo's cache.

## Historical readiness notes

The sections below describe Phase 0 and the pre-approval inspection; they are
retained as history and are superseded by the current setup above.

## Phase 0 verification record

Use Git and Node.js 24. From the repository root run:

```sh
node --version
node scripts/check-docs.mjs
git status --short
```

No npm install, application build, database setup, Docker or WSL is required.
Read [AGENTS.md](../AGENTS.md) and [PROGRESS.md](PROGRESS.md) before changes.

## Phase 1 readiness (not installation instructions executed here)

Phase 1 preflight confirmed missing Go/Rust in PATH and default install locations;
no custom toolchain environment locations or installation records were identified.
WebView2 155.0.4283.62 is registered. Modern C++ build tools remain unverified;
the standard Visual Studio installer/vswhere is absent. No installers were run.

Approval is required before these system changes:

1. Download and run the Windows x64 MSI from [official Go installation](https://go.dev/doc/install).
2. Install Microsoft C++ Build Tools with **Desktop development with C++**, including
   MSVC x64/x86 tools and a compatible Windows SDK, following
   [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows).
3. Download the x64 rustup installer from [official Rust installation](https://rust-lang.org/tools/install/)
   and install the stable MSVC toolchain (Cargo is included).
4. Restart the terminal/agent so PATH changes are visible. Verify `go version`,
   `rustc --version`, `cargo --version`, then compile a native smoke test to verify
   the linker and SDK before attempting Tauri. Pin actual verified versions in the project.

These steps can require administrator approval and substantial downloads/disk space.
Do not reinstall the already registered WebView2 unless runtime verification fails.

After authorization, verify a supported Node/npm pair, stable Go and Rust/Cargo,
and platform-native Tauri prerequisites. Windows needs C++ build tools and WebView2;
macOS needs Apple command-line tooling; Linux needs the documented distribution
webview/build libraries. Follow [official Tauri prerequisites](https://v2.tauri.app/start/prerequisites/)
and [Go installation](https://go.dev/doc/install). Recheck versions and maintenance
status before pinning; do not paste unverified remote scripts into a shell.

The Phase 1 implementer must commit exact tested toolchain selections, package
manifests and lockfiles, then document and actually run install/build/test commands.
No package manifests are intentionally created in Phase 0. Go and Rust were not
available on this session's PATH; native prerequisites remain unverified.

Keep generated profiles, credentials and reports outside source control. Use native
per-user config/data/cache directories via the host adapter. No shared logic may
depend on a drive letter, home-directory spelling or shell executable.

## Master Mirror development

Read the [Phase 3 guide](PHASE-3-IMPLEMENTATION.md). Use repository dependencies,
Node 24 and an installed maintained Edge/Chrome channel. No browser process runs
while browser mode is idle. Use the debug desktop and owned browser fixture; begin
with one worker. Native acceptance uses an explicit local-fixture test environment
flag, not a product workflow. Other sites require verified scope authorization.
Windows 10 evidence is experimental; other platforms require their own tests.

## Guided Independent Mode

Phase 4 adds local SQLite workflows using the existing Node 24 runtime; no extra
system package, Docker or WSL is required. Follow
[the workflow guide](PHASE-4-IMPLEMENTATION.md) for recording, editing, validation,
variables and independent execution. Database location is native app data under
workflows; do not add generated databases, captures or browser profiles to Git.

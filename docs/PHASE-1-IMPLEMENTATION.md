# Phase 1 implementation notes

The source tree contains the desktop shell, settings, resource profiles, hardware
snapshot and Go coordinator health service. Verification status is tracked in
[PROGRESS.md](PROGRESS.md); source existence alone does not establish completion.

## Design direction

MirrorLoad uses a quiet engineering-workspace layout: persistent left navigation,
large readable section headings, aligned hardware facts and plainly labeled engine
availability. Semantic tokens use slate/navy surfaces with a blue accent; no
decorative gradient or animation. System fonts avoid network/font dependencies.
System/light/dark appearance persists per device. Layout adapts from two content
columns to one, and navigation becomes horizontally scrollable at narrow widths.
All actual controls have labels, visible focus and minimum 44-pixel height.

No charts, virtual-user counts, reports, start-test buttons or browser launch
controls are presented as operational. The five future-feature views explain
their phase and provide working navigation back to the dashboard.

## Resource semantics

Hardware is measured by Rust sysinfo on startup/refresh, off the UI thread. Memory
units are bytes internally, GiB in the UI. Application memory sums resident memory
for the native host and descendant processes (including coordinator/WebView2);
shared pages may be counted more than once. Missing measurements remain null.
OS/architecture come from the host. No server-side measurements are claimed.

Eco defaults: CPU 35%, memory 20%, reserve 2048 MiB. Balanced: 55%/30%/2048 MiB.
Performance: 75%/50%/2048 MiB. Custom starts at Balanced. Each profile is editable.
Limits: CPU 10–90%, memory 10–70%, reserve 256–65536 MiB. These are conservative
preferences, not enforced scheduling or tested safe-load guarantees. Displayed
memory budget is the smaller of total-memory fraction and available memory minus
reserve, clamped at zero. There is no RAM-to-user-count conversion.

## Persistence and reliability

Settings use Tauri's per-user app-config directory for `org.mirrorload.desktop`,
with a versioned JSON file. Read and write validation agree; unknown/future versions
and corrupt files cause actionable errors without silently resetting user data.
Writes use a same-directory temporary file, sync and atomic replacement. UI retains
edits on failure. No secrets are stored. SQLite is deferred until test history
justifies a database. A debug-only test-directory override isolates native smoke tests.

See [COMMUNICATION.md](COMMUNICATION.md) for process, authentication and cleanup
details. The native smoke harness uses an ephemeral loopback WebView2 debugging
port only in its child environment. It changes no registry/security settings and
uses an isolated test profile. Production code never enables remote debugging.

## Distribution limits

Development and native debug no-bundle builds are the Phase 1 deliverable. Optimized
release builds are defined but not locally verified. Installers, signing,
notarization, update channels and native macOS/Linux qualification remain Phase 7.
CI builds do not establish Windows 10 runtime support. Current Playwright versus
Windows 10 support remains an ADR-008 browser-mode issue, not a dependency of the
Phase 1 application. No browser automation engine is installed with the app.

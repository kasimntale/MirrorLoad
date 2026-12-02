# ADR-018: Native release recipes and explicit Unix containment gate

Date: 2026-11-25. Status: implemented preparation; native qualification incomplete.

## Context

Phase 7B qualified an experimental Windows package. Its staging script, bundled
Node filename and coordinator resource validation assumed Windows. Tauri already
resolves native resources, and SQLite, storage and telemetry use portable APIs.
Replacing these technologies would discard working behavior without proving
compatibility.

## Decision

Keep the Tauri host, Go coordinator, bundled Node 24.22.3, compiled ESM workers,
locked Playwright/Zod assets and SQLite. Select native recipes explicitly:
Windows x64 NSIS, macOS ARM64/x64 app and DMG, Ubuntu 24.04 x64 DEB. No universal
macOS binary or Linux ARM64 recipe is provided. Reject unsupported targets and
runtime architecture/version mismatches.

Pin each official Node archive hash, extract afresh, retain Windows Authenticode
verification, preserve Unix executable modes, and verify the worker inventory and
real SQLite/dependency loading with the staged runtime. Collect Rust notices from
the target-filtered locked Cargo graph. Keep old generated staging trees in ignored
artifacts so stale modules cannot leak into the next package.

Use the existing resource mapping on every target: `resources/workers` beneath
Tauri's resource directory. Sidecars remain beside the host. Coordinator validation
checks the fixed native layout and file identity. Linux's resource name is the
configured product name, `MirrorLoad`, as used by the pinned Tauri code generator
and resource resolver. This layout still requires an actual DEB installation test.

Browser discovery and launch share fixed absolute stable-channel paths; Chromium
uses the pinned Playwright executable location. Detection is not a sandbox or
version qualification: browser version comes from the live Playwright connection.
No browser download, PATH search or sandbox-disable flag is added.
An installed test reproduced the heavyweight Playwright import exceeding the
five-second discovery deadline. The lookup now reads the locked registry JSON and
filesystem layout without importing the server bundle. A test compares the result
with Playwright's real resolver; new registry overrides require explicit review.
Product discovery and shutdown deadlines remain unchanged.

## Unix containment blocker

Inspection of pinned Playwright's `launchProcess` confirms `detached: true` on
Unix: each browser starts a separate process group. The previous Unix adapter
returned cleanup success unconditionally, while killing only the worker group.
That cannot satisfy ownership, crash cleanup or independent exit confirmation.

Until a native-tested containment implementation exists, production Unix browser
launches fail before worker spawn. Development exit reports remain unconfirmed;
they must not qualify a release. A retained Go process handle is used for worker
termination rather than signaling a potentially reused numeric group ID. Windows
Job Objects and its graceful/forced Stop deadlines are unchanged.

This is an explicit incomplete feature, not a claim of implemented Unix browser
support. Remediation requires a native supervisor that owns detached browser
groups from creation, survives worker death, and confirms exit before releasing
identity ownership. Evaluate Linux delegated cgroups where genuinely available;
macOS needs a separately verified guardian/ownership implementation. Do not rely
on descendant enumeration after reparenting, a bare process group, or a heartbeat
inside the process that can be suspended. Run native crash, suspended-worker,
startup-cancel, unrelated-sibling and persistence-blockage tests before removing
the gate. No new supervisor dependency is introduced without that evidence.

## Consequences

HTTP/reporting packaging preparation progresses without a false browser support
claim. Phase 7C remains partial. macOS signing/notarization, native file dialogs,
system webviews, permissions and all Unix installed-runtime gates remain open.
No new runtime packages, services, VMs, repositories or publication are introduced.

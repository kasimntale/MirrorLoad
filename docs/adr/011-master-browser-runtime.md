# ADR-011: Managed browser windows and bounded mirroring

Date: 2026-10-30. Status: accepted and locally verified; acceptance is recorded in
[PROGRESS.md](../PROGRESS.md).

## Runtime and presentation

Preserve React/Tauri, Rust lifecycle and authenticated Go coordination. Launch a
Node/Playwright worker only for a browser run. Use a headed master browser and a
shared headless browser containing isolated worker contexts. Two Chromium instances (each with its own child processes)
avoid showing every worker window while retaining context-level isolation. A
context is not an OS security boundary. Do not embed untrusted target HTML in the
privileged Tauri WebView; no supported Playwright API makes it a Chromium surface.

Playwright Core 1.64.1 is pinned. On this Windows 10 host, the installed Edge stable
156.0.4314.50 passed an initial sandbox-enabled two-context probe with real input,
click and isolated storage. This is experimental local evidence, not official
Playwright Windows 10 support. No older dependency, sandbox disablement, WSL or
Docker is used. Other platforms require native validation.

Sources checked 2026-10-30:
[Playwright requirements](https://playwright.dev/docs/intro),
[browser channels](https://playwright.dev/docs/browsers),
[Edge lifecycle](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-support-lifecycle),
[Edge stable releases](https://learn.microsoft.com/en-us/deployedge/microsoft-edge-relnote-stable-channel).

## Safety boundary

Reuse immutable Go authorization and exact-path rules. Browser-intercepted GET
requests are forwarded by a dedicated authenticated, rate-limited Go gate, using
the existing checked-IP transport. Browser direct proxy traffic is denied rather
than providing unrestricted CONNECT tunnels. Block service workers, WebSockets,
frames, popups, downloads and form submissions. Preserve TLS verification and the
Chromium sandbox. Network containment needs adversarial local fixture tests before
acceptance; route notifications alone are not proof.

## Actions and state

Capture user intent, not arbitrary DOM mutations. Use stable validated locators,
coalesce typing/scrolling, and keep sensitive field values out of capture/replay
records. Preserve per-worker order with bounded queues and configurable barrier
or independent scheduling. Track completion by browser-operation results and
postconditions, with explicit timeouts, failures and cancellation. Retain bounded
in-memory summaries, not a saved workflow format; Guided Independent Mode remains
unauthorized. Workers start with fresh contexts; master authentication is never copied.

## Qualification

Start with one worker; only try two if resource admission allows it. Browser context
admission uses a separate memory/CPU policy from HTTP users. Native telemetry must
distinguish browser-worker process-tree usage from target-server measurements.
Development uses the installed Node runtime; installer/bundled runtime qualification
is not implied by a workspace debug build.

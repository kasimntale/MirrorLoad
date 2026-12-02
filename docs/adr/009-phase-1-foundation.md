# ADR-009: Phase 1 persistence, communication and verification

Date: 2026-10-28. Status: accepted for Phase 1 implementation.

## Context

Phase 1 needs preferences, hardware and local readiness, but no traffic engine,
workflow database or browser automation runtime. Extra infrastructure would add
packaging and maintenance cost without serving an authorized feature.

## Decision

Use validated versioned JSON in Tauri's app-config directory, with a synchronized
same-directory temporary file and atomic replacement. Rust owns preferences;
the future Go SQLite ownership decision still applies to test history. Reject
corrupt/future settings rather than silently replacing them.

Use a Go standard-library service bound to IPv4 loopback. A random per-launch
token and ephemeral address cross an inherited stdout pipe. The Rust supervisor
retains the token; React receives only validated health. Require exact Host,
reject Origin, authenticate every request and bound protocol reads/timeouts.
Closing inherited stdin requests shutdown; the host waits then force-reaps its
owned process if needed. No shell plugin or arbitrary frontend network command.

Use sysinfo for cross-platform hardware snapshots outside the UI thread. Report
unavailable telemetry honestly and label process-tree resident memory semantics.
Configurable budgets are preferences until measured scheduling is implemented.

Use installed WebView2's child-scoped CDP hook for Windows native smoke testing.
This adds no Playwright runtime to the product and does not resolve the Windows 10
browser-mode support gap. Use pinned cross-platform CI build jobs, with native
runtime qualification recorded separately. No signing or installer claim in Phase 1.

## Alternatives and consequences

SQLite is deferred because a small settings document does not justify it yet.
Browser-direct HTTP was rejected because it would expose the local token and
increase the web-origin attack surface. Named pipes alone avoid HTTP but complicate
portable independent-service testing. The selected contract remains intentionally
small: health only. Same-user malware is outside this credential isolation boundary.
Dependency compilation is substantial even though the application has no browser
worker; runtime resource benefits remain measurements to establish, not promises.

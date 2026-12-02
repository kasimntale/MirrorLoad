# ADR-015: Release runtime design and interruptible reporting shutdown

Date: 2026-11-13. Runtime packaging: selected design only. Shutdown fix: implemented.

Retain Tauri/Rust supervision, Go orchestration, Node SQLite and Playwright. Bundle
an architecture-matched maintained Node runtime and compiled application ESM tree;
retain locked Playwright/Zod packages and required assets. Resolve absolute native
resource paths, never developer PATH or source-tree paths. Separate browser
prerequisites from the self-contained application worker runtime. No browser download
without consent. Layout, alternatives, notices and remediation are in the
[runtime inventory](../RELEASE-RUNTIME-DEPENDENCIES.md). Implement and qualify in 7B.

Reporting initialization can own its call mutex for 30 seconds. Shutdown previously
waited for that mutex before closing input, exceeding the native six-second deadline.
A synchronized real-process test reproduced this. Close now interrupts input first,
waits the existing one-second grace period, then terminates and reaps the adapter
while serializing state teardown. sync.Once prevents duplicate teardown. Domain
state and Stop authorization semantics are unchanged. No initialization timeout,
resource budget or sandbox policy was weakened.

Worker unexpected-exit messages now retain the numeric OS exit code without raw
stderr. This improves diagnosis but does not identify the cause of historical
failures. Independent process checks, not a cleanup snapshot alone, are required
for release evidence. Full forced-descendant cleanup remains an open gate.

The browser engine now publishes its Stop promise before invoking observers or
abort handlers. This makes synchronous reentry return the same promise rather than
starting another teardown. A focused unit regression exercises observer reentry.
Optional lifecycle diagnostics are bounded to 512 fixed-stage events and cannot
throw into cleanup. They contain run ID, elapsed time and ordinal identity, never
raw targets, arguments or credentials. The diagnostic harness additionally records
child exit and pipe-close events in unique per-run directories. No production
shutdown deadline has been increased.

## Windows lifetime containment correction (qualification in progress)

The coordinator now assigns itself to an unnamed, non-breakaway Job Object with
KILL_ON_JOB_CLOSE before launching children. The only job handle is non-inheritable
and retained until OS process teardown; explicitly closing it during normal return
would kill the coordinator before its exit completes. Assignment failure aborts
startup before target traffic. Existing host-environment jobs must permit nesting;
failure is explicit rather than bypassed.

Ownership: Rust host -> coordinator [outer Job] -> per-browser supervisor [nested
Job] -> Node -> Chromium descendants. The supervisor is the same coordinator
executable in a narrow worker-launch mode, and joins its Job before creating Node.
Thus children inherit containment at creation without a suspended-assignment gap.
The outer Job handles coordinator death and includes reporting; the inner Job
permits browser-only escalation without stopping HTTP or reporting. Node's exit
status is preserved by the supervisor. The coordinator retains the per-run Job
handle; the supervisor opens the randomly named Job only to assign itself, then
closes its assignment handle before launching Node. Forced Stop terminates the
Job and uses the retained supervisor handle as a fallback, never PID enumeration.
The coordinator queries active membership for up to one second, and publishes
cleanup complete only after observing zero active members. A failed confirmation
remains pending with a fixed failure message. Residual descendants force a failed
outcome even when termination succeeds. The existing four-second graceful
deadline is unchanged. This adds one small Go supervisor process per browser run.

The Rust host also joins a lifetime Job before Tauri startup to cover WebView2;
native qualification is pending. Each Job has a distinct failure boundary: host,
coordinator, and individual browser run. Per-run membership confirmation is
implemented; independent native qualification remains necessary.
Unix worker process groups are unchanged and their
runtime behavior is unverified here. The new Windows crash regression retains a
kernel process handle and creation timestamp to check exact descendant exit.

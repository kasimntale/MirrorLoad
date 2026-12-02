# ADR-019 — Browser shutdown ownership and packaged worker paths

Date 2026-12-02. Scope is the experimental Windows 10 x64 candidate.

## Decision

Register each browser in the engine before its launch promise settles. Stop
waits for that promise and closes each registered browser once. A rejected
close preserves failure through teardown. Playwright close still runs in
parallel for the headed and headless browser processes. The existing outer
deadline and native Job Object membership check remain authoritative for
forced cleanup. A timeout is an explicit failed outcome in the snapshot and
durable report once cleanup is confirmed.

Require the packaged browser supervisor to use the installed worker and an
owning Job. Checking installed file identity supports equivalent Tauri path
spellings. Execution uses the fixed installed path so Node always resolves
relative imports inside the package. Debug-only diagnostic scripts remain
available through the development supervisor.

## Consequences

The browser still has to exit within the existing grace period. A stalled
upstream close continues to use bounded Job cleanup. No browser flags or
production deadlines were relaxed, and the Unix release gate still applies.
The engine retains the same browser count and target traffic budgets.

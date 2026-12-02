# ADR-013: Measured optimization and native resource feedback

Status: Implemented and locally verified in Phase 5; limitations documented.
Date: 2026-11-05.

HTML discovery profiling identified a full response copy and unnecessary token
materialization. Borrow the byte buffer and inspect tokenizer tag/attribute views;
preserve scope, bounds and navigation semantics. Retain other measured mechanisms
unless reproducible evidence justifies changing them. Do not equate fewer allocated
bytes with a demonstrated end-to-end throughput improvement.

Reuse Rust sysinfo for cross-platform native resource sampling instead of adding
another system-monitoring dependency or coupling domain scheduling to OS APIs.
Deliver validated samples through the authenticated coordinator connection, bound
to one run ID. Keep the sampler independent of React and coalesced progress.
Native runs require feedback; a lost ten-second lease cancels rather than silently
continuing without measurements. Test adapters can supply deterministic samples.

Pause admissions with hysteresis under sustained CPU/headroom/application-memory
pressure. Reduce aggregate dispatch to at most half the configured rate using one
shared pressure clock, retaining existing logical sessions; cancel at the memory
reserve or on missing telemetry. Expose requested and achieved work and the reason
for intervention. Never silently change requested users. Keep browser admission
separate from HTTP capacity and do not relax authorization, sandboxing or fidelity.

Consequences: two-second samples can miss short spikes, summed resident memory can
double-count shared pages, and monitoring failure can terminate an otherwise healthy
run. The initial sample needs a CPU delta interval. Existing admission estimates are
conservative, not hardware capacity guarantees. Performance harnesses remain opt-in,
bounded, local-only development tools, not Phase 6 historical reports or exports.

The real 10/50-session profile found rate/pacing waits dominant and less than 1 ms
mutex delay. Remove the inherited 32-resident-sessions-per-CPU-budget estimate:
resident admission remains memory-bounded at 2 MiB/session while in-flight requests
remain CPU-budgeted and native pressure pauses new sessions. This separates resident
state from work. It does not establish capacity without progressive tests. The
local and desktop fixture grants allow up to 1,000 users for Phase 5 verification,
retaining the 100 RPS ceiling, default ten-user workload and hardware admission.
External authorization limits are unchanged.

Recording now launches only its used master context/browser. Three measured cycles
reduced private memory and startup latency; playback retains fresh isolated workers.
No context state is recycled across users. Browser startup also rechecks memory
before each launch/context allocation, preserving cleanup on rejected allocation.

Native desktop measurements exposed reused Windows parent PIDs: an old unrelated
process could appear below a new application process with the same PID. Require
child creation time to be no earlier than its live parent when walking ownership,
and recheck browser root identity across the CPU sampling interval. Reuse this
traversal for native snapshots and HTTP feedback. A deterministic regression covers
unrelated descendants behind a reused parent ID. The PowerShell adapter also checks
identity between WMI and counter reads. This fixes false memory/CPU attribution,
not physical memory usage. Native sysinfo start-time resolution remains a limitation.

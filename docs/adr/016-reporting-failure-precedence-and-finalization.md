# ADR-016: Reporting failure precedence and owned-cleanup finalization

Date: 2026-11-20. Scope: Phase 7A local reporting reliability correction.

## Evidence and limits

The retained Mirror failure reports a closing adapter pipe. Its intact SQLite
database contains only a running observation at 22,642 ms with zero completed
actions. No first adapter error or exit status was retained; a later pass cannot
establish that historical trigger. A controlled protocol-double test reproduces
the timeout -> adapter termination -> closed-pipe overwrite sequence and failed
before the correction. This proves the error-loss mechanism, not that a timeout
necessarily initiated the historical failure.

The first corrected native run (artifact `1795158000421`) preserved
`REPORT_TIMEOUT` as its first error. The unchanged four-second deadline killed
the adapter and prevented terminal persistence. The reason that particular
acknowledgment exceeded its deadline is unknown; SQLite corruption is not established.

Two additional code defects affect reporting: the initial persistence call runs
synchronously in the Start path, and a worker stopped acknowledgment can become
an immutable cancelled report before owned Job cleanup determines a forced failure.

## Decision

Keep Go as lifecycle authority and Node/SQLite as the persistence adapter. Retain
the first persistence/transport failure, using bounded fixed codes rather than
raw error strings, SQL, paths or stderr. SQLite errors cross the worker boundary
through an allowlist; rollback errors must not replace transaction errors.
Ordinary get/validation failures do not poison the persistence warning.

A broken transport makes that adapter unavailable. A deadline returns an explicit
unconfirmed-persistence error while retaining exactly one pending exchange. Drain
its late acknowledgment before sending another command, preserving reply framing.
Terminal observations get at most one additional bounded reconciliation attempt.
No deadline is extended and no queue grows. Recoverable worker-reported
SQLite operation errors do not invalidate framing, so a later observation can
persist after storage is restored. The first warning remains visible because
earlier observations can be missing. No automatic retry invents or backfills them.

Move initial observations to their existing single observer goroutines. Keep
ordered baseline/periodic/terminal observations and bounded snapshots; do not
introduce a growing queue. Stop never waits on reporting's mutex. A stopped or
failed browser acknowledgment remains stopping in persistence until the coordinator
confirms owned cleanup. Confirmed forced termination persists failed. An abandoned
or unconfirmed teardown persists interrupted when possible. Browser completion
wakes the observer immediately instead of waiting for the next sampling interval.

Coordinator shutdown revokes traffic and performs owned browser cleanup first.
The existing configured shutdown budget now covers report draining too; on expiry
emit a fixed unconfirmed-finalization event and close the reporting adapter using
its existing bounded termination grace. Browser, reporting operation and host
deadlines are unchanged. Host lifetime containment remains the final fallback.

If the adapter is gone, report persistence failure explicitly and retain the last
committed SQLite state. On restart, existing recovery marks incomplete rows
interrupted with null end time and unchanged observed counters. A newly missing
record cannot be reconstructed and is not fabricated. The original failed
database is never modified during forensic/recovery verification; use a copy.

## Verification and consequences

Focused tests cover first-error precedence over timeout/pipe/rollback errors,
privacy, nonblocking Stop, pending-cleanup versus forced terminal persistence,
SQLite restoration, process loss, restart recovery and JSON/CSV/HTML exports.
The native local acceptance hook can inject a hanging browser close only behind
the existing fixture-only acceptance flag, stripped by release hosts. The test
requires a failed terminal report after confirmed Job cleanup.

This preserves working shutdown containment; it does not repair upstream browser
close or prove the discarded historical adapter trigger. Results and any remaining
release blocker are recorded in [progress](../PROGRESS.md).

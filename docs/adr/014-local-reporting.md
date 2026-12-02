# ADR-014 - Bounded local reporting

Status: implemented; local Phase 6 verification recorded in PROGRESS, user
acceptance pending with known native startup limitations.

## Context and decision

Go owns execution and native Rust owns paths/telemetry. Node's built-in SQLite
already stores workflows. Reuse that local runtime with a separate, long-lived
coordinator-owned reporting process. Private inherited pipes carry bounded
commands; one adapter serializes transactions independently of execution locks.
No request-by-request writes, UI-owned persistence, cloud service or new DB driver.

Use a versioned allowlisted model for storage, report views and exports. Retain
120 sampled observations and 100 inspector summaries per run, 20 history rows per
page, and configurable age/count/payload limits. Recovery marks unresolved records
interrupted without inventing final totals or restarting traffic. Stop remains
independent of periodic disk work. Initial preparation has bounded persistence I/O.

This supersedes the proposed Go-direct-SQLite writer while retaining coordinator
ownership. A long-lived process avoids repeated Node startup for every sample.
Raw workflow drafts, variables, paths, selectors, process IDs and arbitrary errors
are excluded. Comparisons cannot prove equivalence of redacted workloads.

## Native export adapter

A pinned native-dialog dependency could not be downloaded even after an approved
network retry. No dependency/lockfile change was retained. A small platform adapter
uses Windows SaveFileDialog, macOS choose-file-name and Linux Zenity. Linux requires
an existing Zenity installation for destination selection; absence fails explicitly.
Export content is generated offline, flushed to a sibling temporary file and
atomically persisted to the user-selected destination. Native platform tests,
including dialogs, must be distinguished from source portability.

## Measurement consequences

HTTP metrics and browser actions/workflows remain distinct. HTTP peak sessions are
engine counters; browser peak contexts are sampled and include the master. Null
means Not measured. Charts show observations without interpolation. Storage payload
limits do not imply SQLite file-size caps or secure erasure of reusable pages.

A separate SQLite ownership transaction serializes adapter lifetimes, preventing
a second desktop instance from recovering another instance's live records. OS
lock release permits crash recovery without storing machine identifiers.
Native JSON parsing enables serde_json float_roundtrip: a native acceptance test
found a one-ULP sampled-rate discrepancy between parsed IPC and untouched export
JSON. Exact report/export equality remains an acceptance assertion.

SQLite may automatically roll back on storage-full errors. The transaction adapter
checks `isTransaction` before explicit rollback so it preserves the original
storage error instead of replacing it with a second rollback error. A bounded
pager-capacity test exercises actual `SQLITE_FULL`, committed-data preservation
and writes after capacity restoration, without exhausting the host filesystem.
Backup/restore verification copies only a closed database, after its WAL has been
checkpointed; copying an active database file alone is not a supported backup.

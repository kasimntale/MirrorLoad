# Phase 6 - Monitoring and reporting

Phase 6 is authorized; Phase 7 is not. Verification status and actual results are
recorded in [PROGRESS.md](PROGRESS.md). See [ADR-014](adr/014-local-reporting.md).

## Model and lifecycle

`engines/browser/report-model.ts` defines schema version 1, application version,
run ID, mode, target origin, timestamps, monotonic elapsed duration, configuration,
resource profile, runtime/hardware family, metrics, inspectors and limitations.
Runtime validation applies to stored records and exports. Unknown versions fail
closed. No database or frontend code controls request generation.

Preparing transitions through running/stopping to completed, failed or cancelled.
HTTP natural completion is completed. Browser stop is cancelled unless all guided
workers report Completed; workflow or process failure is failed. Operation failures
do not necessarily mean whole-run failure: inspect categorized counters. Terminal
reports are immutable. A new storage process marks unresolved records interrupted,
preserving last-observed counters and a null end time. Traffic never auto-resumes.

## SQLite persistence

Rust supplies the report directory under its platform application-config directory;
frontend paths are overwritten. Tests use isolated native directories. Reports
use `reports.sqlite`, separately from `workflows.sqlite`. Migration 0 to 1 creates
the `runs` table (ID, date, mode, state, target, JSON), date index and retention-policy
table transactionally. WAL and FULL synchronous writes protect committed snapshots.
Failed transactions roll back. Corrupt records are reported independently of valid
ones; unsupported future database versions are preserved and rejected.

The coordinator owns a long-lived Node SQLite adapter over private pipes. Sampling
is independent of UI navigation. Target interval is two seconds plus persistence
time. The first preparing record precedes browser start dispatch or HTTP creation
return. Periodic writes use separate locks from execution/Stop. Graceful shutdown
stops engines and waits for final observations. Forced termination can lose the
last unsaved interval; final counts are never inferred. Storage failures are shown
globally, with no success claim. Initialization/recovery is asynchronous with a
30-second startup deadline; new execution is rejected until recovery is ready.
Ordinary storage operations retain a four-second deadline. This prevents a slow
cold start from blocking the UI or being mistaken for a hung disk operation;
it is not silently restarted during active traffic. Stop and restart the application
to recover after adapter failure. No encryption-at-rest or secure-erasure claim.

Bounds: latest 120 samples, first 100 inspector summaries, 20 history rows/page.
Discarded sample count is visible. Default retention: 100 runs, 30 days, 10 MB JSON.
Configurable range: 2-1,000 runs, 1-3,650 days, 0.5-100 MB. Active runs are protected.
Retention applies transactionally on writes/policy changes. SQLite may retain freed
pages for reuse; JSON limits are not physical disk-size limits. Transaction-failure
simulation is not a claim that the physical disk was filled. A separate test caps
SQLite pager capacity to exercise actual SQLITE_FULL, verifies committed records
survive and confirms writes resume when that capacity is restored. Explicit
rollback is conditional because SQLite can automatically abort the transaction.
Closed-database copy/restore is tested for exact terminal records and retention
policy; copying an active database without its WAL is not a supported backup.

## Metric definitions

The model's definition dictionary accompanies JSON, CSV and HTML and the detail UI.
Null is Not measured. HTTP sessions are not rendered-browser visitors.

| Metric | Boundary |
| --- | --- |
| Requested | Configured HTTP sessions/browser workers, excluding browser master |
| Admitted | HTTP sessions started; browser workers observed in summaries |
| Active | Running HTTP sessions including pacing, or contexts including master |
| Peak active | Engine HTTP peak; sampled browser maximum, which can miss short peaks |
| Dispatched | HTTP attempts started, including cancellation before reaching fixture |
| Operations | HTTP terminal success/failure/cancellation or completed/failed worker actions |
| Completed | Successful HTTP response or worker action; not proof of full rendering |
| Failed | HTTP status errors, network failures, timeouts/body limits; browser action failures |
| Cancelled | HTTP cancelled attempts; browser count unavailable |
| RPS | Cumulative terminal HTTP outcomes / monotonic elapsed seconds, including cancellations |
| Mean latency | Dispatch through body handling for noncancelled responses without read errors, including HTTP errors |
| Percentiles | Approximate power-of-two histogram bounds; overflow is not a strict bound |
| Samples | Responses included in histogram, excluding transport/read failure and cancellation |
| CPU/memory | Native application process tree, never target-server resources; shared pages may repeat |
| Available memory | Host MiB, not server memory |
| Startup | Browser launch-to-ready duration, separate from action/workflow execution |
| Workflows | Guided completed/failed workflow executions, separate from action totals |

Rate-slot waiting is excluded from network latency. Missing telemetry and sampling
gaps are not zero-filled. Received bytes, historical browser resources, HTTP
per-session failure/duration counts, browser action dispatch/cancellation counts
and guided timeout categories are unavailable in this collector. Existing live
browser views still show native browser resources and retained action durations.
No distribution is reconstructed from truncated action history.

## Interface and comparisons

Reports/Performance use existing navigation, with mode/status/UTC-date/origin
filters, bounded pages, details, errors, configuration, environment and inspectors.
Lightweight SVG scatter charts show actual points, units and elapsed seconds,
without interpolation; retained ranges are selectable. Global Stop banners remain
available. No synthetic baseline or decorative traffic is generated.

Open a report, then Compare on another row. Values, second-minus-first differences
and percentages are shown where meaningful; zero denominators and cross-mode
deltas are unavailable. Warnings flag mode, target, profile, hardware/runtime,
workload/rate, duration and outcome differences. Redacted workload details cannot
prove equivalence or establish that a website became faster.

## Export and privacy

All three formats derive from the same saved validated report. JSON contains
export/report versions, generation time, definitions and full bounded report.
CSV is a long-form table: `record_type`, `run_id`, `elapsed_ms`, `metric`, `value`,
`definition`. Metadata, summary and sample rows are distinct. Null summary values
are Not measured; null sample values are omitted, never zero. Values are quoted
and formula prefixes neutralized. HTML is self-contained, escaped, script-free,
and includes actual metrics, definitions, configuration, failures, limitations,
environment and sampled tables. A restrictive CSP prevents active report content.

The native export command requests generated content, opens a platform save dialog,
writes a sibling temporary file, flushes and atomically persists it. Cancellation
and failures do not claim success. No arbitrary frontend filesystem-write API exists.
Windows uses .NET SaveFileDialog, macOS AppleScript, Linux existing Zenity. Other
native platforms/dialogs require verification; missing Zenity fails explicitly.

Central allowlisting drops paths/query/fragments/userinfo, cookies, headers, workflow
drafts/variables/selectors/values, local paths, process IDs and raw error messages.
Only target origin, opaque session identifiers and nonidentifying hardware/runtime
families remain. Error categories remain; raw sensitive debugging details do not.
Credential-canary tests cover persistence and every export format.

## Verification and limitations

Run `node --test engines/browser/report.test.ts`, both typechecks, frontend tests,
all coordinator tests/build/smoke, Cargo tests/lint and desktop build. Run
`node scripts/report-integration.mjs` in isolation: six alternating reporting-off/on
trials, five sessions, 20 RPS ceiling, 20 requests per session, fresh owned fixtures.
It verifies exact counters, exports, restart, forced coordinator interruption and
deletion. Earlier duration-boundary cancellation must not be mistaken for fixture
counter loss. Builds must not overlap measurements.

All three native smoke harnesses additionally reconcile saved reports with actual
final engine counters and generate exports. Generation does not itself test the
native save dialog. UI history/comparison, dialog and forced-native-restart evidence
must be reported separately. Windows 10 x64 is the available host; source portability
and Go cross-compilation do not establish Windows 11/macOS/Linux native support.

The Phase 5 sustained 500-session benchmark and rejected 1,000-user tier remain
historical evidence and are never injected into dashboard results. No large load
benchmark is needed to populate reports. Missing essential acceptance evidence
keeps Phase 6 partial.

Database recovery has one owner: a separate report-owner.sqlite connection holds
an IMMEDIATE transaction for the adapter lifetime. A second adapter fails closed
instead of interrupting live records. SQLite releases ownership after process death.
Corrupt unfinished documents retain their bytes but their index state becomes
interrupted, allowing explicit deletion without inventing a valid report.

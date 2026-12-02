# Phase 7A final remediation evidence

This is debug qualification, not a release package. The milestone remains open
until the final checkpoint below is recorded. Failures are retained under ignored
artifacts; do not publish raw local artifacts without privacy review.

## Shutdown diagnosis

The coordinator begins its four-second worker shutdown budget on receiving a
stopping/failed/stopped snapshot. That budget includes browser process exit,
Playwright temporary-profile cleanup, final IPC and worker exit. No timeout changed.
In run 053bc2e2748b8336d924a88070a395ef, both browser-close calls began at approximately
9,916 ms; both pages, contexts and browser connections closed by 10,263 ms. Neither
close promise acknowledged before the coordinator forced termination. All sampled
process identities were subsequently absent. This confirms escalation after browser
disconnection, not a spontaneous worker crash. It does not identify why Playwright's
process/cleanup completion stalled. Its installed process launcher waits for child
close and temporary-directory cleanup after disconnect; new diagnostic events
distinguish child exit, pipe closure and process close on future reproductions.

Evidence: artifacts/browser-lifecycle/1794594578280-df9f1c8d-a840-43d4-aa63-5878ac87cd5a/order.
The previous shared log and overwritten scenario files are no longer used by the
updated harness. Each scenario has a unique directory and current run ID. Engine
events are capped at 512; driver/process events are separately capped. No raw
Playwright stderr or launch arguments are recorded. Process snapshots include PID
and creation time; assertions never infer identity from a process name alone.

Verified improvement: Stop installs its shared promise before synchronous observers
or abort handlers can reenter it. The regression verifies one promise and completion;
a separate test verifies diagnostic-sink exceptions cannot prevent cleanup. This
is not claimed as the cause of the historical closure stalls.

## Controlled lifecycle scenarios

Normal closure and ordered replay passed in individual runs. A retained ordered
replay failure is described above. Deliberately nonreturning browser close and a
lost final acknowledgment both reached forced termination with bounded cleanup.
An early worker exit reported code 23. Stop during navigation, a missing-element
DOM wait and coordinator cancellation passed. Each of those passing scenarios
checked sampled child identities after coordinator exit and fixture quiescence.

The first lost-ack injection awaited a promise with no remaining event-loop handles;
Node exited 13, so its forced-termination assertion failed. The corrected injection
keeps an explicit timer alive and passed. This is a harness correction, not a
production timeout change. Two-context qualification and all forced-crash combinations
must not be inferred from these one-worker scenarios.

## Native fault matrix

The first attempt had an incorrect cleanup-helper path and is retained as failed.
After correction, real debug native execution passed the following with temporary
profiles and sampled process-exit verification:

| Scenario | Result and scope |
| --- | --- |
| Fresh profile | Passed reporting initialization and shutdown |
| Populated workflow/report profile | Saved a real two-request report and unvalidated workflow; both survived restart |
| Interrupted history | Killed the identity-checked owned coordinator during actual execution; restart marked report interrupted |
| Unavailable storage | A file obstructed the report directory; explicit initialization failure, responsive Stop |
| Locked storage | A second report-owner transaction denied access; explicit failure, responsive Stop |
| Reporting worker early exit | Test-only preload exited 23; explicit failure, responsive Stop |
| Browser worker early exit | Test-only preload exited 23 before browser allocation; failed snapshot and zero fixture traffic |
| Resource headroom denial | Oversized reserve against actual telemetry denied admission with zero traffic; no host-memory exhaustion |
| Shutdown during reporting initialization | Test-only worker blocked before initialization; native shutdown completed about 1.13 seconds |
| Host termination | Owned host was terminated; all sampled descendants exited |
| Cancellation during browser startup | Stop returned in about 4.99 seconds; zero contexts and sampled descendants exited |

These use the existing debug host and rebuilt coordinator. Injected Node preload
files exist only in temporary artifacts. No user database, system memory limit or
global environment setting was changed. Startup-before-bootstrap exit is covered
by a new Rust child-process test, not yet counted until its native test run passes.

## Dependency security disposition

Locked npm audit completed with zero reported advisories. Neither cargo-audit nor
govulncheck was found in the inspected tool locations; neither was installed.
OSV version matching queried 246 registry Cargo packages from the Windows-filtered
metadata, x/net v0.62.0 and Go standard library 1.27.3: 248 queries. No Cargo/x/net
matches; standard library matched GO-2026-6859. This is version matching, not
call-graph reachability analysis, and excludes other-target dependency inventories.
The first query incorrectly supplied the go-prefixed version and returned obsolete
matches; it is retained but invalid for conclusions. Numeric 1.27.3 was rechecked.

[GO-2026-6859](https://pkg.go.dev/vuln/GO-2026-6859) concerns concurrent HTTP/1
response-header writes and MaxBytesReader body reads; fixed versions include Go
1.27.4. MirrorLoad's decode function performs bounded reads before returning to the
handler and its response writes; no concurrent triggering path was identified in
the inspected handlers. This is not a full reachability clearance. Treat the
toolchain patch as required before release qualification. No new Go runtime was
downloaded or installed because that requires explicit permission.

## Licensing and production gates

[Dependency license inventory](DEPENDENCY-LICENSE-INVENTORY.json) records 247 Cargo
metadata entries including the workspace and build dependencies. It is not an
installed-artifact SBOM. Preserve MIT/BSD/Apache/Unicode/Zlib and other applicable
notices; choose alternatives consistently. MPL-covered cssparser, cssparser-macros,
dtoa-short, option-ext and selectors require their applicable license and covered
source availability information, including modifications if any. No dependency
source was modified. Node must carry the full exact-runtime license/third-party
notices; Go runtime and x/net need their notices. Branded browsers remain detected
external prerequisites; Playwright's license does not grant browser redistribution.

PATH-based runtime/helpers, inherited NODE_OPTIONS/NODE_PATH, acceptance-hook
exclusion, and native per-user permission verification remain explicit production
gates. The fault preload demonstrates why release environment sanitization matters;
it is not a remotely accessible application command. Installer privilege behavior
cannot be qualified before an installer exists. No legal/security clearance is claimed.

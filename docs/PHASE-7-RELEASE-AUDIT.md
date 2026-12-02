# Phase 7A reliability and release audit

Checkpoint: Phase 7A complete for local Windows debug scope, November 20, 2026. No milestone 7B work or release
artifacts. [Runtime inventory](RELEASE-RUNTIME-DEPENDENCIES.md) and
[candidate gates](RELEASE-READINESS-CHECKLIST.md) distinguish design from delivery.

## Final correction disposition

The November 20 reporting correction supersedes the historical checkpoint below.
The first corrected native run retained `REPORT_TIMEOUT`, establishing that the
four-second acknowledgment deadline killed the adapter and prevented terminal
reporting. The latest implementation preserves one in-flight exchange and drains
its late acknowledgment without extending deadlines. Fatal pipe errors still stop
adapter reuse; first errors and persistence warnings are never overwritten by
cleanup or later success. SQLite failures use bounded safe codes.

Terminal browser persistence waits for owned cleanup, with forced failure and
unconfirmed interruption distinct from success. Storage never holds the Stop lock;
shutdown drains reports only after browser cleanup within the existing budget.
Go reporting 7/7, focused Stop checks/vet, Node reporting 22/22, browser typecheck
and coordinator smoke passed. Original-database copy recovery preserved exact
counters/samples and marked interrupted, without inventing metrics or end time.
See [progress](PROGRESS.md) and [ADR-016](adr/016-reporting-failure-precedence-and-finalization.md)
for retained failures, code decisions and final native acceptance disposition.

Final rebuilt verification passed: slow-close/lost-ack with failed durable reports
(`1795159133050-e3d51e7d-0a8b-412b-ba3d-e91eeb73eaf5`), native Mirror
(`1795159213537`, normal cancelled report and controlled forced failed report,
4,118 ms Stop, zero contexts/complete cleanup, exact exports), Independent
(`1795159307989`, ten sessions/90 requests) and Guided (`1795159345333`, two
workers/17 actions/49 requests, exit 0). No reporting warning occurred in the final
Mirror run. Earlier failing evidence remains retained. There is no remaining 7A
blocker; installed-candidate/runtime/notice inclusion and platform gates remain
later-phase requirements. Phase 7B needs explicit approval; no publication,
distribution or version-control actions are authorized by this closeout.

### Historical November 19 checkpoint

Approved-update continuation supersedes the approval-pending notes below:
Go 1.27.4 installed with elevated MSI exit 0. Coordinator tests/vet, desktop build,
three binary-version checks, coordinator smoke, targeted slow-close/lost-ack and
Independent passed. Corrected Mirror assertions accept explicit failed/forced
cleanup, and a subsequent Mirror run passed report/export/cleanup checks.
The failed first Mirror run also recorded a closing reporting pipe and unsaved
results, which remains unresolved. Exact evidence and corrective action are in
[progress](PROGRESS.md). A passing rerun does not clear this new failure.
The 248-entry advisory refresh no longer matches the Go advisory, and the updated
255-entry notice inventory has no missing notices. No 7B or release qualification
is inferred from these debug results.
Guided also passed post-update in artifacts/native-guided/1795108213306 with two
workers, 17 completed actions, 49 requests, durable reports and final cleanup.
Documentation checks passed (151 local links); the new reporting failure remains
the specific incomplete 7A item despite passing mode reruns.

This section supersedes historical outstanding-work statements below. The Windows
Job containment, bounded Stop and 14/14 lifecycle plus 13/13 native fault evidence
are preserved. Graceful browser-close failures remain explicit failed outcomes;
forced Job cleanup requires zero active members. Upstream root-cause research is
not a remaining gate under the final authorized scope.

The [six notice gaps](THIRD-PARTY-NOTICES.md) are resolved with version/revision-bound
texts and hashes, plus the Microsoft loader notice and five MPL source references.
Inventory artifacts/license-review/1795083138057 has 255 entries and no missing
top-level notices; a portable copy is in docs/third-party/inventory.json.
Candidate notice inclusion and exact packaged closure remain 7B gates.

Fresh uncached Go ownership/blocked-write tests passed, including unrelated-sibling
survival. Targeted slow-close/lost-ack each passed with two fixture requests,
explicit failed/forced outcomes and observed descendant exit in
artifacts/browser-lifecycle/1795083380157-199b4358-6f00-4235-9b94-d1878ea0f7af.
Sandbox zero-request attempts are not qualifying close-injection evidence; the
harness now rejects cases that never reached sampled browser readiness.

Independent and Mirror native results are recorded in [progress](PROGRESS.md).
Two Independent profile-restart failures (WebView2 resource-in-use) were retained.
The harness now checks descendant identities within the existing five-second
bound before reusing a profile; the subsequent Independent and Mirror passes
include this check. This is a test-harness correction, not a browser.close repair.

Guided then exposed a process-exit sampling race (null StartTime) in the helper.
Unknown identities now remain pending within the existing bound; pass artifacts
are emitted after final close. The initial attempt's premature pass file is
superseded by its failure/exit status. Corrected run
artifacts/native-guided/1795083731319 passed nine actions, 40 requests and final
cleanup. The exact earlier failure and all three final mode runs are in progress.
Final documentation and script syntax checks passed; notice recheck again found
255 entries and zero missing top-level notices.

Go 1.27.3 remains installed. [The official 1.27.4 update](GO-1.27.4-UPDATE.md) needs
explicit installation approval, rebuilds, binary-version checks and focused
post-update verification before 7A can be marked complete. No dependency or
functional application change was made in this correction.
The official MSI is downloaded and verified: 66,203,648 bytes, SHA-256 matches
official metadata, valid Google LLC Authenticode signature. It is not installed.

## Confirmed findings and uncertainty

Current corrective evidence: 13/13 native fault cases passed in
artifacts/native-faults/1795017324338, with sampled PID/creation identity exits.
All three native modes passed in native-smoke/1795017501500,
native-browser/1795017551184 and native-guided/1795017624715 under artifacts.
The final 14-run lifecycle aggregate is artifacts/lifecycle-final-1795018104147.json;
the additional sampled startup rerun checked 19 identities in
artifacts/browser-lifecycle/1795018165958-93cb5a40-8d8b-4201-9b35-ce0e5dfe5fb9.
Forced navigation/slow-close/lost-ack/early-exit outcomes are explicitly failed
product outcomes with confirmed cleanup, not graceful successes. Three normal
shutdowns passed. Prior failed runs remain retained.

Fresh Go tests/vet/smoke, 30 Node tests, 26 frontend tests, 12 Rust tests, strict
Clippy, typechecks and the debug desktop build passed. The unrelated sibling
canary survived Job termination. The blocked-write Stop regression failed before
the mutex-order correction and passed after it. Job membership confirmation and
pending-cleanup admission prevent premature completion or replacement runs.

Standalone empty-browser close still timed out at four seconds in
artifacts/playwright-close/1794991734899-808bf7cb-bf43-462a-a5fc-2ee40d65a504;
page, multiple-context, ordered, exited-process and disrupted-transport cases passed.
No claim is made that containment repairs Edge/Playwright graceful closure.

The November 18 OSV refresh (248 queries, artifacts/advisories/1795018392196)
matched GO-2026-6859 and
[RUSTSEC-2026-0543](https://rustsec.org/advisories/RUSTSEC-2026-0543.html).
The latter is an informational unmaintained-chrono advisory with no patched
version. Cargo tree --locked --offline --target x86_64-pc-windows-msvc -i chrono
reported nothing to print for the current default application build; this does not
clear optional features or other platforms. The rebuilt coordinator identifies
go1.27.3, so Go remediation remains pending explicit system-update approval.

Local notice inventory artifacts/license-review/1795018068088 contains 255 entries
with top-level file hashes. Missing top-level notices: alloc-stdlib 0.3.0,
selectors 0.38.0, webview2-com 0.39.1, webview2-com-macros 0.8.1,
webview2-com-sys 0.39.1 and installed Node v24.15.0. These are review gaps, not proof
of absent nested/source notices. Exact redistribution notice/source resolution
remains open; no runtime package was staged or distributed.

R1: Reporting shutdown took the same mutex as the up-to-30-second initialization
call. The native host waits only six seconds before killing the coordinator.
A synchronized real Node protocol-double regression reproduced a shutdown exceeding
three seconds before the fix. Shutdown now closes input before waiting for the
mutex and kills/reaps the adapter after its existing one-second grace period;
sync.Once makes concurrent close requests idempotent. Initialization retains its
30-second deadline and execution remains gated. This is a verified defect, not
proof of the cause of earlier reporting-pipe failures.

R2: Early browser-worker termination discarded its exit code. The failed snapshot
now includes only the numeric exit code; no raw stderr, target data or local path
is exposed. A worker that consumes its start command and exits 23 is the regression
case. Raw stderr remains intentionally unavailable; future diagnostics should use
bounded allowlisted stage codes, not publish arbitrary Node/Playwright logs.

R3: Historical WebView2 timeout occurred before the harness obtained a CDP target.
The old harness did not retain enough process/permission/environment observations
to establish a cause. Ten later outside-sandbox passes are not proof of a sandbox
cause. Filesystem policy, WebView2 initialization and resource pressure remain
hypotheses. No security settings or production timeouts were relaxed.

R4: Historical queue failure lacked a current-run assertion artifact. The old
diagnostic wrapper overwrites bootstrap/scenario files and appends a shared log;
an old queue-exit file cannot explain a new run. Forced worker termination versus
runtime failure cannot be reconstructed reliably. Passing retries do not erase it.
Full run-isolated browser diagnostics and forced descendant cleanup qualification
remain release blockers, not claimed resolved by numeric exit diagnostics.

The continuation reproduced an order-scenario failure outside the sandbox:
startup and crash scenarios passed, then ordered replay reached the third input
and value assertions before browser.close began at 08:55:56 UTC. One browser
reported exit 0 and close completion at 08:55:57; the other had not completed in
the retained log. The worker reported exit 1 and no current-run final artifact.
This directly rules out sandbox restriction as a sufficient explanation for all
failures. The coordinator now distinguishes its own four-second forced shutdown
from spontaneous worker exit using an atomic marker; the deadline is unchanged.
Why browser closure can stall remains unresolved. Queue/ingress were skipped after
this suite failure, rather than counted as passed.

## Actual reliability evidence

Earlier ten-cycle run passed coordinator/reporting readiness and shutdown without
independent descendant verification. The enhanced harness samples PID plus creation
time before shutdown and checks those identities after shutdown. Its first attempt
failed because the new PowerShell script was blocked by execution policy. It now
uses the same process-local policy invocation as the existing sampler; no system
policy is modified. A later run passed nine immediate exit checks; the tenth check
failed, while a subsequent inspection found no survivors. That attempt remains failed.

Final run `artifacts/startup-cycles/1794559878529/` passed ten cycles against the rebuilt shutdown-fix coordinator:
one fresh profile, nine reused profiles, 12 observed processes per cycle. Each
passed a bounded five-second descendant-exit check. Host readiness was approximately
1.63-2.21 seconds; reporting readiness 2.32-3.11 seconds. Debug executable only;
no reboot, cache flush, browser workload or installed release qualification.
Sampling cannot prove absence of unobserved transient descendants.

Fresh Go tests/vet cover authentication, denied scope/redirects, resource admission,
Stop, asynchronous reporting initialization and the new shutdown regression.
Coordinator build and real-process smoke passed: ten HTTP sessions, 57 reconciled
requests, isolated cookies, denied unauthenticated/hostile-origin calls, EOF shutdown
and closed ports. All 28 Node boundary/workflow/reporting tests and browser typecheck
passed. Storage tests include owner-lock rejection, restart recovery, invalid paths,
closed backup/restore and actual SQLite pager exhaustion. These are not native UI
tests of every startup scenario. The early-exit test initially had an incomplete
scope/config fixture and was corrected; this was a test setup failure.

Still outstanding: native startup with populated workflows/reports and interrupted
history in this checkpoint, native unavailable/temporarily locked storage, host
shutdown during initialization end-to-end, independent forced browser-tree cleanup,
and fresh Rust/desktop build checks. Earlier Phase 6 evidence is historical only.

## Preliminary security and licensing review

The read-only trust-boundary review followed native operation allowlists, measured
resource substitution, native storage-path substitution, strict loopback Host/Origin
and bearer validation, same-origin exact-path/expiry rules, checked-IP transport and
browser gate. Browser traffic uses authenticated GET forwarding; CONNECT, service
workers, WebSockets, frames, popups/downloads and unapproved writes are denied.
The sandbox remains enabled. Reports use allowlisted projection, HTML escaping and
CSV formula protection; raw capture/error payloads are not durable reports.

Tracked release findings:

| ID | Finding | Required resolution |
| --- | --- | --- |
| S1 | PATH-based Node and OS-helper resolution; inherited Node environment | Absolute trusted runtime/helper paths; scrub NODE_OPTIONS/NODE_PATH/debug hooks |
| S2 | Worker contains development acceptance branches | Exclude hooks and test imports from staged production closure; negative tests |
| S3 | Host forced kill targets coordinator, not a demonstrated whole tree | Qualify ownership containment and forced cleanup across each platform |
| S4 | SQLite/profile permissions inherited from OS defaults | Verify per-user ACL/mode and shared-machine behavior; no encryption claim |
| S5 | Browser stderr discarded; historical failures unresolved | Redacted stage/run/time diagnostics and retained failure artifacts |
| S6 | Installer privileges and runtime resources not implemented | Per-user installation and tamper/path validation in 7B; no installer security claim |
| S7 | Advisory coverage incomplete | Rust and Go advisory scans and runtime/browser security review before distribution |

npm audit reported zero advisories in the earlier same-day baseline, not proof of
absence of vulnerabilities. No new dependencies were installed. Locked production
npm packages are Tauri API (Apache-2.0 OR MIT), Playwright Core (Apache-2.0), React,
React DOM, scheduler and Zod (MIT). Go x/net v0.62.0 requires its BSD notice plus
Go runtime notices. Node redistribution requires the exact runtime's full bundled
third-party license text, not only a top-level MIT statement.

Offline Windows-filtered Cargo metadata enumerated 247 packages, all with license
expressions. This includes build dependencies, not proof all 247 ship. Expressions
include MIT/Apache alternatives, BSD, Zlib, Unicode-3.0, and five MPL-2.0 packages:
cssparser 0.37.0, cssparser-macros 0.7.1, dtoa-short 0.3.5, option-ext 0.2.0 and
selectors 0.38.0. Preserve applicable notices and provide the covered source/source
location for redistributed MPL code; see [Mozilla's FAQ](https://www.mozilla.org/en-US/MPL/2.0/FAQ/).
MirrorLoad's own Apache license does not relicense dependencies. This preliminary
inventory is not final legal clearance or a completed artifact SBOM. The initial
unfiltered offline metadata command failed because an Android crate was not cached;
Windows filtering succeeded. Other target inventories remain outstanding.

Do not redistribute branded Edge/Chrome under assumptions about Playwright's license.
The selected first design detects user-installed maintained browsers. Bundled
Chromium, if later selected, needs its own notices, update and platform validation.
Review [Node notices](https://github.com/nodejs/node/blob/main/LICENSE) using the exact
chosen release rather than treating the moving main branch as artifact evidence.

## Checkpoint decision

Upstream research leads include Playwright
[temporary-profile cleanup](https://github.com/microsoft/playwright/issues/42109)
and [Edge inherited-pipe closure](https://github.com/microsoft/playwright/issues/41210)
reports. Neither establishes the cause here. Inspection of pinned coreBundle.js
shows graceful close waiting for child close, followed by temporary-directory
cleanup. Our failed integrated runs lacked process-exit events before forced
termination; the passing standalone run observed exit before stdio close and
close settlement. No upstream workaround was copied or browser security weakened.

November 18 ownership correction: host, coordinator and browser-run Job boundaries
are implemented as described in ADR-015. The per-run Job handle remains with the
coordinator; cleanup completion now requires an active-member count of zero.
Go tests/vet passed, including detached descendant survival after worker exit,
forced Job reaping, exact process-handle identity checks and idempotent cleanup.
The first fixture incorrectly expected a non-detached Node child to outlive its
parent; its missing/already-exited child failures are retained, not product passes.
Strict Clippy and all 12 Rust tests passed. Native debug qualification is recorded above.

A separate coordinator defect is confirmed: Stop acquired writeMu before closing
the input pipe, while a blocked command writer held that mutex. The graceful-stop
timer had not started, so this wait was unbounded. A synchronized os.Pipe regression
failed with the old ordering in 1.01 seconds (Stop waited for command write mutex).
Stop now closes the concurrent-safe StdinPipe directly, interrupting pending Write
before entering its bounded waits. This is independent of the standalone Edge
failure; do not assign all historical stalls to the mutex defect.

The prior self-owned-Job implementation passed normal, slow-close, lost-ack,
worker-exit and crash; a second run passed two normal cycles, order, queue, ingress
and navigation, then failed cancel after disconnect without close acknowledgment.
Final production membership-verification reruns are recorded above. These changes
establish containment mechanisms, not a Playwright repair.

Go advisory context review verified installed go1.27.3 windows/amd64. The only
MaxBytesReader wrapper is in api.go decode. Inspected callers complete body decoding
before response writes; no goroutine receives the request body or ResponseWriter,
and no MaxBytesHandler or EnableFullDuplex use was found. The advisory's concurrent
read/write prerequisite was not found in this static review. This is neither race
detector proof nor remediation. Approval for a system Go update remains pending.
The official patched installer is https://go.dev/dl/go1.27.4.windows-amd64.msi;
verify SHA-256 against the official download JSON before installation. After approval,
verify go version, rebuild, inspect go version -m on each coordinator binary, rerun
Go tests/vet/smoke, desktop build and serial three-mode/shutdown regressions.

Fresh rebuilt-coordinator lifecycle attempt on November 17 failed in normal before
the order/slow-close/lost-ack/worker-exit cases could execute. Retained directory:
artifacts/browser-lifecycle/1794909882081-4111acea-b076-4b5a-8b83-be4a761e30a4.
The first browser disconnected before the engine shutdown request; its process
exit code was 2147483651 (0x80000003). Both browser-close acknowledgments then
arrived, and the second browser exited 0. This attempt establishes a browser-process
failure preceding shutdown, not a proven cause of the historical closure stall.
No descendant snapshot was captured before readiness, so cleanup is not qualified.

The approved outside-sandbox rerun also failed normal shutdown in
artifacts/browser-lifecycle/1794909948127-061cd0a9-8d57-41a9-bb38-b81367459345.
Both pages/contexts closed and browsers disconnected about 289 ms after shutdown
request, but neither browser-close acknowledgment nor browser-process exit event
was retained before the coordinator's forced termination. The final driver
assertion artifact was absent. A subsequent independent identity check returned
no surviving sampled processes; it does not prove the original deadline was met.
Order, slow-close, lost-ack and worker-exit were skipped after this failure.
This reproduces the closure blocker outside the sandbox and narrows investigation
to browser process exit/Playwright close completion after protocol disconnect.

November 17 continuation: fresh crash injection passed in
artifacts/browser-lifecycle/1794909145118-f18c75da-b909-4293-8bd1-8e3858d507e0,
but the newer retained November 13 crash artifact reports surviving Edge and
identity-helper identities. Node exit and Playwright close acknowledgments alone
are insufficient proof of descendant cleanup. Windows forced teardown uses
taskkill /T from the worker PID; durable ownership across ancestor death is not
established. The smallest corrective implementation is lifetime-bound process
containment, followed by crash and forced-stop tests with independent identity
checks. Do not fix this by lengthening deadlines or declaring retries conclusive.

Three selected native cases passed outside the sandbox in
artifacts/native-faults/1794909481556: locked storage and restart recovery,
headroom admission denial, and shutdown during blocked reporting initialization.
All observed identities exited. All three preceding sandbox attempts timed out
before WebView2 readiness; retain artifacts/native-faults/1794909253621 as failures.
The harness now isolates startup logs by scenario and initial/restart launch.
This corrects evidence retention, not the product shutdown failure.

OSV version matching of 248 entries returned one match, GO-2026-6859, against
declared Go 1.27.3 (artifacts/advisories/1794909229836). The
[official advisory](https://pkg.go.dev/vuln/GO-2026-6859) describes a net/http
MaxBytesReader concurrent body-read/header-write race, fixed in Go 1.27.4.
The API uses MaxBytesReader; its decoder reads synchronously, but complete
reachability analysis was not performed. Treat toolchain remediation as open.
No other queried entries matched; this does not establish advisory clearance.
The Cargo input is the existing Windows-filtered metadata, not a fresh artifact
SBOM. cargo-audit and govulncheck were not found on PATH. Notice/source handling
for the recorded MPL dependencies remains required before distribution.

Packaging architecture and release gates are documented; runtime staging remains
7B work. See the final correction disposition above for current blockers; the
following historical checkpoint has been superseded by that disposition.
7B requires explicit authorization; publication and external distribution remain
unauthorized.

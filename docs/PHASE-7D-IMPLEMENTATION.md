# Phase 7D — Windows beta reliability, security and quality

Status is **Completed for the controlled Windows 10 x64 candidate**.

Scope is the local experimental Windows 10 x64 installation. Native Windows 11,
macOS and Linux qualification remains pending. The Unix production browser gate
remains in effect. Phase 7E and distribution require separate authorization.

## Startup reliability correction — 2026-12-02

Times below are relative to the host launch request. The coordinator creation
time comes from Windows process identities, and readiness comes from the
coordinator's own structured log. The UI observation remains a separate measure.

| Retained artifact | First WebView2 process | Coordinator spawn | Coordinator ready | UI ready observed |
| --- | ---: | ---: | ---: | ---: |
| `1796229498131` | 0.200 s | 1.488 s | 3.106 s | 4.644 s |
| `1796230500738` | Unobserved | Unobserved | Unobserved | Missed the window |
| `1796231628467` | 1.625 s | 39.162 s | 51.902 s | Missed the window |

The delayed launch spent 37.537 s between the first observed WebView2 process
and coordinator spawn, then 12.740 s between coordinator spawn and ready.
Tauri's pinned setup order creates the automatic WebView before invoking the
callback that starts the coordinator. The release code changes Windows setup
to schedule the owned coordinator before constructing the unchanged configured
window. This removes the serialization. The retained run cannot identify the
exact WebView2 or Windows operation responsible for its long creation time.
Report-adapter initialization requires the coordinator's authenticated endpoint.
It can overlap UI observation, but it cannot account for the pre-spawn delay.
See [ADR-020](adr/020-windows-startup-overlap.md).

The corrected unsigned installer SHA-256 is
`81c95c2ce3917e96d5a9cc50ab4bc34dcfadae709ce97fb2195599b6af5744e0`.
The optimized build reused the verified frontend and unchanged staged sidecars.
The isolated installation passed the 953-file audit in
`artifacts/release-audit/1796233312772`.

All ten serial attempts in `artifacts/release-startup-cycles/1796233313742`
passed the unchanged 45-second UI window and the native-handle exit check.
There was no concurrent native compilation. The first cycle started from a
fresh isolated native profile. Subsequent cycles reused it. No OS reboot or
cache flush was performed. The original profile was restored.

| Cycle | Profile | Coordinator spawn | Coordinator ready | UI ready | Sampled identities exited |
| ---: | --- | ---: | ---: | ---: | ---: |
| 1 | Fresh | 6.437 s | 7.393 s | 11.422 s | 9 |
| 2 | Reused | 0.054 s | 2.248 s | 2.719 s | 11 |
| 3 | Reused | 0.048 s | 2.275 s | 3.171 s | 11 |
| 4 | Reused | 0.051 s | 2.096 s | 2.912 s | 11 |
| 5 | Reused | 0.053 s | 2.184 s | 2.688 s | 11 |
| 6 | Reused | 0.073 s | 2.294 s | 3.992 s | 11 |
| 7 | Reused | 0.051 s | 2.123 s | 2.764 s | 11 |
| 8 | Reused | 0.062 s | 2.229 s | 2.664 s | 11 |
| 9 | Reused | 0.056 s | 2.157 s | 2.544 s | 11 |
| 10 | Reused | 0.058 s | 2.191 s | 3.864 s | 11 |

Coordinator spawn preceded WebView construction completion on every attempt.
On the fresh profile, authenticated health succeeded at 7.510 s while WebView
construction was still in progress, finishing at 9.786 s. The new stage log
also exposes a 5.976 s Windows process-spawn call on that first attempt. That
cost is visible in the result and did not require a deadline change.

The final corrected candidate passed `--strict-stop` once in
`artifacts/release-runtime/1796233394767`. Independent reconciled 14 fixture
requests and stopped a separate active run in 3.69 ms. Mirror replayed one
navigation and stopped in 2.09 s. Guided replayed two actions and stopped in
1.44 s. All three normal Stops persisted cancellation. Suspending the installed
worker produced a failed forced-stop report in 4.05 s and left the unrelated
sibling alive. Nine sampled process-tree exit audits passed. The installed IPC
rejected missing credentials, hostile origins, unauthorized browser starts and
out-of-scope paths. Low-memory admission, locked SQLite, worker and coordinator
faults, interrupted recovery and JSON/CSV/HTML exports also passed. The original
profiles were verified active with no pending restore record.

A focused frontend test passed for focusing Guided Emergency Stop and
activating it with Enter against a mocked bridge. Installed Guided keyboard
activation, narrow-window rendering, themes, text scaling and visual focus
indicators remain manual checks. Earlier installed Independent keyboard
evidence is retained below.

## Shutdown correction

The retained 7B and 7C runs both used Edge 158.0.4370.33. In the 7B example,
Mirror and Guided initialization took 3.22 s and 3.42 s and normal Stop took
0.84 s and 0.90 s. In the 7C example initialization took 20.65 s and 18.20 s,
and normal Stop reached forced cleanup at 4.33 s and 4.45 s. The retained
installed runs cannot pinpoint what delayed shutdown. Earlier standalone traces
observed protocol disconnect without a confirmed browser-process exit within
the deadline. Playwright waits for the browser-process close event and temporary
directory cleanup, so protocol disconnect by itself is insufficient evidence.

Stop owns each browser close, including browsers that finish launching during
cancellation. A rejected close records failure and still lets the other browser
finish closing. The coordinator retains authority over Windows Job membership
and marks deadline escalation failed even when a terminal worker message races
with it. Timeout and termination controls are the same four-second grace and
bounded native fallback. See [ADR-019](adr/019-windows-beta-shutdown-and-runtime.md).

## Security verification

- The Windows browser supervisor requires an owning Job and resolves the actual
  installed worker path. Production imports use the installed directory even if
  the caller spells that file using an equivalent Windows path. This closes the
  entry-point validation gap without changing Job Object behavior.
- The compiled production closure excludes acceptance modules. The candidate
  validation rejects architecture, version and Node digest mismatches, plus an
  unowned production supervisor. The source contract and loopback tests exercise
  authorization expiry, redirect/scope restrictions, IPC and resource bounds.
- The reporting suite passed 22 checks covering SQLite rollback, interrupted
  recovery, sensitive payload omission, HTML escaping and CSV formula protection.
- npm reported zero advisories. The Windows-filtered Rust and Go inventory
  matched 248 queries. Updated `url` to `2.5.9` and its required `form_urlencoded`
  to `1.2.3`. The final match list contains the informational chrono maintenance
  notice and a cookie advisory whose affected systems exclude Windows.
  [URL advisory](https://rustsec.org/advisories/RUSTSEC-2026-0592.html),
  [chrono notice](https://rustsec.org/advisories/RUSTSEC-2026-0543.html),
  [cookie advisory](https://rustsec.org/advisories/RUSTSEC-2026-0594.html).
- The bundled Node is the signed 24.22.3 Windows runtime. It includes the
  November security fixes. Node scheduled its next security release for
  December 9, after this December 2 qualification.
  [Node release](https://nodejs.org/en/blog/release/v24.22.3),
  [Node security announcement](https://nodejs.org/en/blog/vulnerability/december-2026-security-releases).

## Focused development checks

Both TypeScript checks, six browser contract and Stop tests, nine workflow
checks, 22 reporting checks, Go tests/vet, the staged worker checks and the
docs and script syntax checks passed. The full optimized Windows build used
the existing verified frontend output. It rebuilt the native host for the
patched Rust lockfile. The sandbox denied the initial Cargo index and crate
downloads and one OSV refresh. The approved retries succeeded. The first
browser typecheck caught an ES2024 test helper in the ES2023 suite, which was
replaced before the successful rerun.

An additional optimized Cargo test run finished compilation and passed three
coordinator unit checks. Two integration checks failed in their fixture setup
because they require the debug coordinator path and supply no installed
resources. The documented debug-profile suite was last run in 7C. The installed
7D protocol and lifecycle checks below exercised the actual release resources.

## Installed verification

Candidate evidence is retained under ignored `artifacts` directories. An
installed pass requires actual observations from the package under test. Source
and staging checks only cover their respective boundaries.

- The optimized native build and unsigned NSIS installation passed. Installer
  size is 29,813,492 bytes and SHA-256 is
  `33cc63af3220cabc9421483e4d9a57ed82bf8c9dd27eeedb7a394a2b68d29d48`.
  `artifacts/release-audit/1796229372060` verified 953 installed files and
  124,147,541 bytes, the native sidecars, the exact NSIS host marker and the
  staged worker digests. No production acceptance hook was present.
- The installed manifest lists 254 native/frontend/Go build inputs. Five without
  top-level upstream license files have packaged supplements. The validly signed
  bundled Node has its full license. The package also contains the WebView2 SDK
  notice and the MPL covered-source notices and provenance.
- The checked installation, native configuration and reports directories have no
  allow rules for Everyone, Authenticated Users or built-in Users. This is a
  local ACL observation, without a second Windows account access test.

### Installed startup and shutdown

The first three native cycles reached Coordinator ready and shut down normally
with all 11 observed process identities exited each time. The first used a
fresh isolated native profile. The second also confirmed keyboard navigation
and focus on the New Test heading. Its automation probe timed out looking for
the Start control in the visible accessibility tree. That attempt is retained.
The original native profiles were restored.

| Installed UI artifact | Ready upper bound | Idle interval | Idle CPU time | Working set | Private memory | UI close observation |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `1796229465919` | 17.65 s | 3.30 s | 0.047 s | 457.6 MiB | 238.5 MiB | 1.54 s |
| `1796229498131` | 4.64 s | 3.11 s | 0.375 s | 414.8 MiB | 243.8 MiB | 1.42 s |
| `1796229535809` | 5.33 s | 3.15 s | 0.094 s | 415.1 MiB | 246.6 MiB | 0.94 s |

Startup and close include accessibility-probe overhead. CPU is cumulative
process-tree CPU time within each short idle interval. Shared pages may be
counted in multiple processes' working sets. These are bounded local samples.

### Installed three-mode regression

`artifacts/release-runtime/1796229659019` passed the strict full harness, with
Edge 158.0.4370.45 and one browser worker. Normal Mirror and Guided Stop had to
return `stopped` and persist `cancelled`. The upgraded Edge build and faster
initialization differ from the historical failing run, so this result cannot
isolate which factor contributed to the improved running-browser shutdown.

| Scenario | Installed observation |
| --- | --- |
| Independent | Three isolated sessions reconciled 14 real fixture requests and persisted completion. Normal Stop during a separate active request took 2.95 ms and persisted cancellation. The fixture count stopped increasing. |
| Mirror | Initialization 5.86 s. One replayed navigation. Normal Stop 1.51 s with complete cleanup and a cancelled report. |
| Guided | Recorded, saved, validated and replayed the workflow. Playback initialization 3.69 s, two completed actions and normal Stop in 1.17 s with a cancelled report. The saved workflow survived restart. |
| Forced Stop | Suspended the sampled installed worker. Stop returned in 4.04 s with complete cleanup and a durable failed report. Unrelated sibling survived. |
| Browser worker crash | Intentionally terminated the sampled worker. The run failed, cleanup completed and the failed report was retrievable. |
| Coordinator failure | Abrupt failure while a browser was running. Observed owned processes exited and a new coordinator started. |
| Report adapter loss and recovery | Storage failure was surfaced. Independent Stop took 1.68 ms. On restart the durable incomplete run became interrupted with the same committed metrics and samples and a null end time. |
| Locked SQLite | A competing installed coordinator was refused storage initialization and execution. The existing history was preserved. |
| Low memory and scope | The synthetic low-memory and unapproved-path configurations were rejected before any additional fixture request. |
| Missing browser | The absent Playwright Chromium produced installation/channel guidance and complete cleanup. |

Nine independent Windows process-exit audits passed for sampled trees. The
process audit observed both managed Edge roots with the Playwright debugging
pipe and without the browser sandbox-disable flag. This verifies launch
configuration, with no claim about OS-wide egress isolation. The installed IPC
denied unauthenticated and cross-origin requests and unauthorized browser
starts. Startup succeeded with the inherited Node and WebView injection
canaries present. Source tests additionally covered authorization expiry and
redirect rejection using controlled fixtures.

The coordinator plus report adapter became ready in 1.45 s, including 0.67 s
for report initialization and observation. The three status round trips under
the conservative active Independent workload ranged from 1.60 to 1.81 ms. Nine
exports per format produced JSON in 3.09–8.27 ms, CSV in 3.84–12.47 ms and HTML
in 3.53–8.60 ms. These are authenticated IPC latencies for small local reports.
JSON content was reconciled with the durable report. CSV and HTML output bytes
were retained and their protection behavior verified by dedicated source tests.
The harness did not measure an incremental reporting-on versus reporting-off
cost. No large-capacity workload was run.

The separate browser-closure timeout probe
(`artifacts/release-runtime/1796229980850`) suspended one sampled Edge root
while its Node worker stayed responsive. Stop reached bounded escalation in
4.05 s. The durable report remained failed, the sampled browser tree exited,
and the unrelated sibling survived. This fault differs from suspending the
worker itself in the strict regression.

### Accessibility observations and limitations

The installed keyboard check in `artifacts/release-ui/1796230005413` used Enter
to open New Test, verified focus moved to the heading, and activated the
focusable Stop test control with Enter during a one-session local run. The
installed UI reached a cancelled outcome. It used the existing settings UI to
save a 512 MiB reserve in the temporary profile. The result does not cover the
Guided Emergency Stop keyboard path.

The earlier visible-tree probe missed the offscreen Start button. Its first
retry captured the installed low-memory error when the default 2 GiB reserve
left zero capacity for the ten-session proposal (`1796229622760`). A later
attempt failed locating the reserve control because the Windows PowerShell
output changed the dash in the accessibility label (`1796229843453`). All
three failures are retained. The corrected helper used offscreen discovery and
a stable label prefix, without changing product admission or UI behavior.

Six installed launches reached Coordinator ready within the standard observation
window and completed shutdown with the independently observed trees gone. The original Windows
profiles were restored after each set. The installed UI automation verified
accessibility names, heading focus, keyboard activation and the low-memory
error. Missing-browser guidance was verified through the installed runtime.
Live Narrator output, visual focus rings, light and dark rendering, narrow
layout, text scaling, OS reduced-motion settings and the native export dialog
were outside the recorded installed UI observations. The stylesheet contains
no app-defined CSS animations or transitions. That source observation does
not establish behavior under an OS reduced-motion preference.

The final appearance retry (`1796231893444`) observed readiness at 3.94 s but
could not find the Settings control in the resized window's automation tree.
The window-close automation pattern was unsupported in that state. The test
terminated its own host. A later native-handle audit confirmed all 11 sampled
identities had exited. The initial profile-restore attempt encountered a
directory lock. The restore retry succeeded, the original profile is active,
and no restore record is pending. The inconclusive appearance probe was
removed from the test driver. Its artifacts remain retained.

### Historical startup reliability gap

The later appearance-check launches `1796230500738` and `1796231628467` missed
the standard 45-second UI readiness window. During the first, an optimized Cargo
test build was active, and the process-sampling helper also timed out. The test
terminated its owned host. The second ran after compilation. It started the
coordinator 39.2 s after the app launch and logged coordinator readiness at
51.9 s overall. The UI closed normally and all nine sampled identities exited.
The evidence shows a late coordinator spawn and a slower bootstrap. It does not
isolate the product or system step responsible for either delay. Original profiles
were restored. These attempts remain in the startup record.

### Disposition

The corrected candidate passed the ten-attempt startup gate and the installed
three-mode and controlled failure gates. The earlier late and unobserved runs
remain in the record. The exact cause of the historical Edge close remains
unconfirmed. A future stalled close uses bounded Windows fallback and reports
failure. The installer is unsigned and Windows 10 browser support remains
experimental. The scoped advisory checks found no known unmitigated critical
issue. Windows 11, macOS and Linux qualification remains pending. Phase 7E
awaits separate authorization.

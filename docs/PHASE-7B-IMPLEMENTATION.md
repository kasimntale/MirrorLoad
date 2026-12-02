# Phase 7B: Optimized production build and Windows packaging

Authorized November 20, continued November 21, 2026. Local Windows x64 only.
Local packaging and focused installed acceptance completed November 23, 2026;
awaiting user acceptance. No distribution or Phase 7C approval. Earlier dated
pending/failure entries below are retained history; final disposition is at the end.

## Build inputs and layout

The established ADR-015 layout is retained. Tauri packages the optimized Rust host,
Go 1.27.4 coordinator and Node 24.22.3 x64 as native sidecars. Compiled ESM workers
and locked playwright-core 1.64.1/Zod 4.6.7 resources live under resources/workers.
The actual runtime manifest includes hashes, versions and the application import
closure. No browser binary or global development runtime is an installed dependency.

Node was selected from the [official release index](https://nodejs.org/dist/index.json).
The [official archive](https://nodejs.org/dist/v24.22.3/node-v24.22.3-win-x64.zip)
matches the [official SHA-256 list](https://nodejs.org/dist/v24.22.3/SHASUMS256.txt):
e612af99f626ab415ea225af6bce5c971feb448cb5cae250bb1c3fa50c5f7d9f.
The extracted executable has a valid OpenJS Foundation Authenticode signature.
MirrorLoad's own binaries/installer are unsigned unless explicitly stated otherwise.

Commands from the repository root:

```text
node scripts/stage-release.mjs
node scripts/verify-release-workers.mjs
node scripts/release-build.mjs
```

Staging requires the verified archive extracted under artifacts/release-downloads.
It compiles only the entry-point import closure, removes the explicit acceptance
block before emission, excludes test modules/maps/TypeScript and includes locked
package runtime assets and notices. It uses the patched Go compiler with trimpath,
symbol stripping and a production-only runtime flag. The Rust release profile uses
optimization level 3, thin LTO, one codegen unit, stripped symbols and abort panic.

The release build emits one per-user NSIS installer. WebView2 is an explicit
prerequisite; the installer does not download it or browsers. Maintained Edge or
Chrome must already be installed for browser modes. Windows 10 browser operation
remains experimental. Installed data belongs to the native per-user application
directories and must survive reinstall/uninstall unless explicitly removed by users.

## Security boundaries

Rust resolves worker resources through Tauri's absolute resource directory. The
production coordinator rejects a worker path outside its installed resource layout
and validates required modules before bootstrap. Node resolves only beside the
coordinator; production has no PATH fallback. Node/Playwright/acceptance and WebView2
debug environment controls are scrubbed. The export dialog uses Windows' trusted
system-directory PowerShell executable. Jobs, target authorization, sandboxing,
resource admission, Stop deadlines and first-error reporting remain unchanged.

## Evidence and retained failures

- Worker verification passed in artifacts/release-worker-verification/1795248629333:
  bundled Node 24.22.3 x64, 13 application modules, real SQLite initialization,
  Guided storage and browser worker entry point with development tools off PATH.
- The first worker check expected an array instead of the existing workflow list
  response object. Corrected the assertion to the documented response; no product
  behavior was changed. Its generated test data is retained.
- The initial coordinator build hit sandbox Go-cache access denial; the permitted
  build succeeded. Initial installer commands failed before native compilation on
  a relative config path and inherited npm working directory. The release driver
  now supplies an absolute config and explicitly builds the frontend from root.

Installed application, installer lifecycle, three-mode acceptance, measurements
and final artifact audit are pending. These worker checks alone do not complete 7B.

## November 22 continuation

No previous build process or completed installer remained at resume. Restarted
the optimized build. Frontend typecheck/build passed (124 modules; JavaScript
385.11 kB / 113.40 kB gzip; CSS 12.56 kB / 3.64 kB gzip). Frontend tests passed
26/26 across six files. Packaging JavaScript syntax checks passed.

Reduced-PATH worker verification passed again in
artifacts/release-worker-verification/1795325347905: bundled Node 24.22.3 x64,
13 application modules, SQLite reports, workflow storage and browser entry point.

The documentation checker initially traversed generated release-worker licenses
and rejected upstream whitespace. It now excludes this ignored generated tree,
as it already excludes dependencies and binary/build output. Original third-party
license bytes remain intact. The corrected check passed: 48 documentation files,
161 local links. This is a checker scope correction, not notice qualification.

Coordinator tests and Go vet passed, and the development coordinator smoke
reconciled 57 requests from ten isolated sessions with authentication, EOF shutdown
and closed ports. Reporting tests passed 22/22. An initial reporting-test command
named a nonexistent file and executed no tests; the corrected command used
report.test.ts and report-worker.test.ts. Rust formatting passed.

The optimized native host built in 9m18s (4,859,904 bytes). Packaging then failed
when the sandbox denied the NSIS download (socket error 10013). The approved
outside-sandbox retry reused the completed native build and downloaded/hash-checked
NSIS 3.13 and nsis-tauri-utils 0.5.3. Repatching the already patched host emitted
Tauri's missing bundle-type-marker warning; no automatic-updater qualification is
claimed. Installer completion and installed acceptance remain pending.

### Resumed installed verification

The NSIS installer was found complete (29,806,315 bytes), with an existing isolated
installation outside the repository. Retained artifact audit
artifacts/release-audit/1795326064277/inventory.json passed, but does not establish
runtime acceptance. Earlier installed UI startup failed in
artifacts/release-ui/1795326285316: Tauri's canonical extended-length Windows
resource path was rejected by a spelling comparison in the coordinator. Runtime
validation now compares existing absolute file identities against the fixed
installed worker. The focused regression covers the extended-length form, distinct
files with identical contents, relative paths and directories.

Earlier runtime acceptance artifacts/release-runtime/1795326200193 completed
Independent (14 requests) but failed browser navigation authorization. Fresh
attempt 1795350676108 failed SQLite initialization with fetch errors; the next
attempt completed Independent (14 requests) but failed browser startup with forced
termination. None qualifies three-mode acceptance. Startup failures now retain
coordinator diagnostics and close the owned child before the harness exits.
Rebuild, reinstall and installed acceptance remain required.

The full coordinator tests and Go vet passed after the path correction; all three
focused production-runtime tests passed. Reduced-PATH staged worker verification
passed in artifacts/release-worker-verification/1795350976882. The package rebuild
initially failed both inside and outside the sandbox because a copied x/net
license retained its module-cache read-only attribute. Generated staged files are
now made writable without changing license bytes or original module-cache files.

## November 23 continuation

The corrected optimized host built in 7m48s and NSIS packaging completed. Reinstall
into the existing isolated outside-repository directory exited 0. Installed UI
artifacts/release-ui/1795351978978 reached Coordinator ready and passed the process
audit with developer PATH removed and injection canaries present. The actual
coordinator command used Tauri's extended-length resource path, confirming the
path correction. Recorded readiness was 11,254 ms including UI Automation probe
overhead. One short sample measured 434,065,408 working-set bytes and 256,675,840
private bytes across the owned tree; this is not a sustained idle benchmark.
The later host exit was 0 with coordinator_stopped recorded.

Runtime attempt artifacts/release-runtime/1795414373995 failed browser startup:
Edge 158.0.4370.33 was detected, zero target requests were recorded, and forced
cleanup completed. Direct bundled-runtime diagnostic probes reached contexts,
pages and capture setup with normal and reduced PATH. They retained close-deadline
failures rather than treating forced cleanup as graceful. The engine diagnostic
also recorded approximately 24 seconds importing its module tree before startup;
its deny-all gate deliberately prevents navigation and is not acceptance evidence.
Product deadlines, sandboxing and Job ownership remain unchanged. Browser mode
acceptance and installer lifecycle/data-preservation checks remain pending.

### Installed candidate checks

Artifact audit artifacts/release-audit/1795415289881 passed: 962 files,
124,431,509 installed bytes. The unsigned installer is 29,813,311 bytes, SHA-256
faa10a9e98a0a50011d417bae6fd07a79f4bbce3d310a9ae1d7b5dcb2f466832.
Reinstall, uninstall and fresh reinstall passed in
artifacts/release-install-lifecycle/1795415835007. The two existing native SQLite
files retained identical hashes throughout. This does not claim populated-history
upgrade coverage; the isolated UI profile had initialized reporting databases.

Runtime attempt 1795415023516 completed Independent (14 requests), Mirror replay
(one action, explicit forced failed terminal report, 4,520 ms Stop), and the
missing-browser diagnostic. Its external PowerShell fault helper exceeded its
10-second instrumentation timeout. That helper now has a separate 60-second bound;
the product Stop deadline is unchanged. Attempt 1795415215208 failed startup
navigation after one request. Subsequent tests use the already-supported 15-second
navigation configuration, without changing product startup or shutdown deadlines.

Attempt 1795415366214 completed Independent, Mirror replay (4,144 ms Stop and a
failed durable report), and missing-browser checks, then failed the independent
exit check after controlled worker suspension. Four sampled Edge/helper identities
were still reported within its five-second check, despite complete product cleanup.
Those PIDs were gone at the later inspection. This is retained as an unresolved
observation, not relabeled a passing cleanup check or a proven process leak.

The release exit checker now probes retained native handles with a zero-time wait
and creation-time comparison. Live, different/reused, exited and inaccessible
identities are distinguished; unknown states still fail after the unchanged
five-second observation bound. Its live-process, changed-identity and retained
exited-process self-tests passed. It saves per-identity evidence beside samples.
No product ownership implementation changed. Attempt 1795416368272 subsequently
failed replay when Edge entered an error-page URL; scope enforcement stopped it.

Isolated Independent/Guided/recovery acceptance passed in
artifacts/release-runtime/1795416542136: 14 reconciled HTTP requests; Guided
recording/save/validation/restart/playback with two successful actions; reports and
JSON/CSV/HTML exports; actual process-exit checks; and adapter-loss recovery with
unchanged metrics/samples and null end time. Guided Stop took 4,206 ms and correctly
persisted failed after forced cleanup. Adapter-loss Stop took 13.5 ms. Earlier
resource-admission denial remains a failed attempt, not part of this passing run.

The isolated forced-Mirror rerun passed in
artifacts/release-runtime/1795429222568. It independently completed 14 HTTP requests,
then suspended the owned browser adapter. Stop took 4,064 ms, reported failed with
forced termination, and persisted the matching failed report and three exports.
The unrelated Node sibling survived. Native-handle checks found 21 browser-tree
identities absent and one already exited, with zero live/unknown identities;
the four sampled coordinator-tree identities were absent after shutdown. This is
fresh passing evidence, not retroactive clearance of the earlier ambiguous check.

Reproduce focused checks with `node scripts/release-runtime-acceptance.mjs INSTALL`
and optionally `--guided-only` or `--forced-only`. Each artifact declares its scope;
a subset is never reported as the full suite. `INSTALL` must be the actual isolated
installation outside the repository. The external diagnostic probe is not packaged
and does not qualify browser mode execution. Original failures remain retained.

Rust verification passed all 12 tests after a 3m20s test-profile build, including
native coordinator health/shutdown and complete HTTP framing. Combined attempt
1795429566593 passed normal Mirror replay with graceful Stop (1,827 ms and a
cancelled report), missing-browser checks, and forced-Mirror Stop (4,039 ms,
failed report, unrelated sibling alive). It then exposed a driver ordering race:
navigation was sent before the asynchronous Record command reached Recording,
allowing navigation to invalidate the recording command's page evaluation. The
driver now observes Recording before navigating; no product recording code changed.

## Final local disposition

The final combined run artifacts/release-runtime/1795429718691 passed:

- Independent: three sessions and 14 reconciled fixture requests, isolated cookies,
  completed durable report and exact exports.
- Mirror: one successful replay action, graceful Stop in 841 ms, cancelled report;
  missing-browser diagnostic and cleanup; controlled adapter suspension followed
  by failed forced Stop in 4,047 ms, failed durable report, exact exports and
  survival of the unrelated Node sibling.
- Guided: actual recording, save, validation, restart persistence and independent
  playback; two successful actions; graceful Stop in 898 ms and cancelled report.
- Reporting-adapter loss: explicit first-error warning, 4.3 ms HTTP Stop, restart
  recovery as interrupted, null end time and unchanged committed metrics/samples.
- All sampled identity exits passed the native-handle checker. These checks do
  not prove ownership of unobserved transient processes or retroactively clear
  earlier failures.

Final artifact audit artifacts/release-audit/1795429882923 reverified the same
installer hash, 962 installed files and 124,431,509 installed bytes after the
installer lifecycle exercise. Original native profiles were restored using the
recorded backup; qualification profiles and all runtime evidence remain archived.

Phase 7B is complete for local experimental Windows 10 packaging and focused
acceptance, not broad release readiness. Early startup/navigation failures and the
old ambiguous exit check remain disclosed. This phase does not claim repeated
startup reliability, maximum capacity, populated-history upgrade coverage, Windows
11/macOS/Linux qualification, signed distribution or an automatic updater. The
installer requires existing WebView2 and a maintained installed Edge/Chrome browser.
No dependencies, browser sandbox settings, ownership rules or product Stop/startup
deadlines changed during verification. No commits, publication or distribution.
Phase 7C-7E require explicit authorization; stop at this boundary.

Final documentation verification passed: 48 documentation/convention files and
165 local links. Packaging/acceptance JavaScript syntax checks passed. Diff
whitespace checking passed for tracked-file scope; this inherited working tree
remains untracked, so the documentation checker provides the new-doc checks.
Final inspection found no MirrorLoad host/coordinator/Node process remaining and
confirmed the profile-restoration record. No Git identity, index, commit, tag,
remote or publication changes were made.

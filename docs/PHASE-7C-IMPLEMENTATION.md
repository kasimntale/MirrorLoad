# Phase 7C: Cross-platform compatibility and verification

Authorized 2026-11-25. Phase 7B accepted for experimental Windows 10 x64 packaging.
Status: **Partially Completed: native targets are unavailable and Unix browser containment remains incomplete**.
Phase 7D/7E, publication, distribution and Git mutations are not authorized.

## Accessible environment

Read-only native OS inspection reports Windows 10 Pro, version 10.0.19045, 64-bit.
Only this local Windows desktop is available. No connected native macOS/Linux
runner was found, and no Windows 11 host was supplied. A later WSL inspection
found an existing Ubuntu 24.04.4 x64 distribution. Its systemd user session failed
to start and Node, Go, Cargo and pkg-config were absent from PATH. No build tools
were installed there; it is not a native Ubuntu desktop qualification result.
The first sandbox WSL query was denied; the approved read-only query supplied this
evidence. No VM, system dependency, remote repository or cloud infrastructure was
created. Existing GitHub workflow files are preparation only; none was dispatched
or pushed.

## Source and build preparation

- `release-platform.mjs` selects Windows x64, macOS ARM64/x64 and Linux x64.
  Node 24.22.3 archive hashes are pinned from the previously retained official
  SHASUMS256.txt. `prepare-release-runtime.mjs` verifies and freshly extracts the
  selected archive. It downloads Node only when explicitly run as a build step
  with the archive absent; it never installs a browser or system dependency.
- Staging executes the native Node to validate version, platform and architecture,
  preserves Unix executable permissions, compiles the production import closure,
  stages locked dependencies/assets, and collects target-specific Cargo notices.
  Old staging trees are archived under ignored artifacts before restaging.
- Worker verification checks inventory hashes, native Node identity, real module
  resolution, SQLite, workflow storage and browser entry-point loading with
  development tools removed from PATH. This does not launch a browser.
- Release packaging selects NSIS on Windows, app/DMG on macOS and DEB on Linux.
  Ubuntu 24.04 x64 is the initial Linux baseline. WebKitGTK 4.1, GTK and Zenity
  are package prerequisites. macOS minimum version is 14.0, with system WKWebView.
- Rust uses the correct Node executable suffix; Go validates Windows,
  `Contents/Resources` macOS and package `usr/lib/MirrorLoad` Linux resources.
  Production Node stays beside the coordinator with no PATH fallback. Startup
  rejects manifest architecture/version and Node executable-hash mismatch.
- Native export helpers use fixed `/usr/bin/osascript` and `/usr/bin/zenity`
  paths. Existing native per-user storage, SQLite and sysinfo measurement remain.
  Unix permission behavior, actual dialogs and webview integration are untested.
- Browser discovery uses the same absolute executable selection as launch. Stable
  Chrome/Edge and explicitly provisioned pinned Playwright Chromium are detected
  separately. Unavailable/unsupported channels are labelled; actual version comes
  from a live browser connection. Chromium sandboxing remains enabled.
- Production environment scrubbing includes Unix dynamic-loader controls for
  child processes. This does not claim protection from injection before the host
  starts; signed native distribution remains a later gate.

See [ADR-018](adr/018-native-release-targets.md) for decisions and consequences.

## Unix process ownership: incomplete implementation

Pinned Playwright starts detached browser groups. The inherited Unix adapter's
unconditional cleanup-success return was incorrect. Production Unix browser
launches now fail explicitly before spawning; HTTP mode remains available. Debug
cleanup remains unconfirmed instead of falsely complete. Repeated browser runs
are not supported while cleanup is pending. Worker termination avoids a stale
negative process-group PID. Windows Job Object containment is preserved.

This milestone has **not implemented qualified Unix browser supervision**. It is
an actual source blocker, in addition to missing native testing. Native remediation
must own detached browser groups from creation, retain safe identities through
cleanup, handle host/coordinator/worker crashes and suspension, reap children, and
confirm bounded shutdown independently of report persistence. Remove the gate only
after native failure tests, including an unrelated surviving sibling, pass.

## Platform matrix

Compilation and packaging never imply installation or native runtime compatibility.
Entries marked Not tested must remain so until evidence is recorded.

| Target | Compilation | Packaging | Installation | Installed runtime | Browser | Reporting/exports | Cleanup | Limitations |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Windows 10 x64 | Optimized host and Go passed | NSIS created and audited | Installed and audited | Three-mode regression passed; final resource correction checked separately | Edge runs; final Edge/Chrome discovery passed | SQLite, exports and recovery passed | Jobs verified; normal browser Stop used forced fallback | Experimental upstream OS scope; unsigned; graceful Stop not established in this run |
| Windows 11 x64 | Not tested natively | Not tested on Windows 11 | Not tested | Not tested | Not tested | Not tested | Not tested | Windows 10 does not qualify Windows 11 |
| macOS 14+ ARM64 | Go cross-compile passed; native Rust Not tested | Not tested | Not tested | Not tested | Production disabled: containment gate | Not tested natively | Not tested; implementation incomplete | Requires native ARM64 build/runner and signing qualification |
| macOS 14+ x64 | Go cross-compile passed; native Rust Not tested | Not tested | Not tested | Not tested | Production disabled: containment gate | Not tested natively | Not tested; implementation incomplete | Separate native x64 package; no universal claim |
| Ubuntu 24.04 x64 | Go cross-compile passed; native Rust Not tested | Not tested | Not tested | Not tested | Production disabled: containment gate | Not tested natively | Not tested; implementation incomplete | WSL lacks build tools; native WebKitGTK/GTK/Zenity and sandbox tests outstanding |

## Verification evidence

- Platform/discovery unit checks: 4 distinct checks passed, including the final resolver parity test. Both TypeScript checks passed.
- Go tests/vet, native coordinator build and smoke passed. Smoke reconciled 57
  fixture requests from ten isolated sessions; authentication, hostile-origin
  rejection, EOF shutdown, closed ports and credential-free logs passed.
- Go cross-compilation passed for Linux amd64, Darwin amd64 and Darwin arm64.
  The initial sandbox cache denial failed; the approved retry passed. These are
  Go compilation results only, not Rust/package/native execution results.
- Reporting and shutdown unit checks: 24 passed. Rust tests: all 12 passed after
  a 4m38s test build, including native health, HTTP framing and owned child shutdown.
  Rust formatting passed.
- Frontend production build passed: 124 modules; JavaScript 385.98 kB / 113.72 kB
  gzip, CSS 12.56 kB / 3.64 kB gzip. A first UI test attempt passed 13 tests but
  failed to start workers for three other files. Focused reruns exposed an outdated
  App bridge mock, which was corrected. Across the final per-file runs all 27 tests
  passed, including the new browser-availability UI assertion. No clean combined
  rerun is claimed; already-passing files were not repeated unnecessarily.
- Windows staging passed: 15 application modules, 948 inventoried worker files,
  17,117,766 worker bytes before the manifest. Node 24.22.3 x64 passed archive,
  executable identity and Authenticode checks. Selective extraction of just Node
  and LICENSE also passed, avoiding unused npm/header extraction on future runs.
- First worker verification (`artifacts/release-worker-verification/1795589275355`)
  failed at the new 15-second import instrumentation deadline during compilation.
  The bounded harness now allows 60 seconds and persists future failure details;
  product deadlines are unchanged. Corrected verification passed in
  `artifacts/release-worker-verification/1795589402301`: inventory hashes, native
  identity, dependency resolution, real SQLite, workflow storage, browser worker
  import and discovery CLI with developer tools off PATH.
- Real production coordinator rejection checks passed in
  `artifacts/release-rejection/1795589610539`: incompatible architecture, version
  and Node hash each exit 1 before bootstrap. No browser or target was launched.
- Documentation and packaging-script syntax checks passed; optimized packaging
  and installed Windows results are recorded below.

### Windows candidate after tool-session recovery

The optimized build completed while the tool session was interrupted. Its final
terminal exit record was unavailable at recovery; no build was repeated to recover
a log. The completed host is 4,860,416 bytes and the NSIS installer is 29,805,646
bytes, SHA-256 `b50dcb5f3407612ccba649dfab9cac2bd122d2b3513cd737482cc4344c45c503`.
Installation into the existing outside-repository qualification directory exited
0. Original native profiles were isolated in a separate 7C backup scope.

Artifact audit `artifacts/release-audit/1795609763602` passed: 964 installed files,
124,443,507 bytes; all staged worker hashes and both native sidecars match. The
new direct host-byte comparison initially failed. Inspection proved the only
difference was Tauri's documented-in-source three-byte bundle-type marker at
offset 4,636,661 (`UNK` to `NSS`). The corrected audit permits exactly that unique
patch and rejects any other difference. Build host SHA-256 is
`8bfccfce2d35c5438142a63ddfa7d229aa7e394fa767fcb4f9ddc97d339da678`;
installed host SHA-256 is
`98607411de1de061ae624959f7f9422de47f5f4e5fc420b5e90756ad080d9c08`.
No product packaging code or binary was changed to make the audit pass.

Installed component regression `artifacts/release-runtime/1795609485482` passed
the full harness scope: 14 reconciled Independent requests; one real Mirror replay;
missing-browser handling; forced-Mirror cleanup with the unrelated sibling alive;
Guided recording/save/validation/playback with two actions; SQLite reports and
JSON/CSV/HTML exports; restart recovery with unchanged committed metrics/samples.
Native-handle exit checks passed. Coordinator shutdown was 250 ms; adapter-loss
HTTP Stop was 29 ms. Normal Mirror and Guided Stop required forced termination
(4,331 ms and 4,451 ms) and truthfully persisted failed reports. Controlled forced
Mirror Stop took 4,274 ms. These are bounded fallback results, not graceful passes;
the accepted Windows shutdown investigation was not repeated.

Native UI `artifacts/release-ui/1795609863794` reached Coordinator ready with a
16,045 ms accessibility-observation upper bound. The reduced-PATH/injection-canary
process audit passed. One short sample recorded 409,169,920 working-set bytes and
226,074,624 private bytes; this is not a sustained benchmark. Normal UI close
exited 0. Accessibility expansion initially selected an ambiguous label, then an
unsupported Invoke pattern; using the actual disclosure control's Expand pattern
revealed the browser detection error below. These helper failures made no product
configuration changes.

### Focused discovery correction

The installed UI honestly showed discovery unavailable. A direct, traffic-free
probe reproduced HTTP 400 after 5,665 ms, while the same bundled CLI returned the
correct three channels in 5,595 ms. Importing the entire Playwright server bundle
exceeded discovery's five-second deadline. Discovery now reads only filesystem
metadata and the pinned Chromium registry JSON/layout. A parity test compares its
path with the actual Playwright resolver. The deadline is unchanged. All three
discovery tests and both typechecks passed; a source probe returned the expected
Edge/Chrome detected, Chromium unavailable statuses in 534 ms.

Only the worker resource changed; native host and frontend inputs are unchanged.
The CLI's supported `bundle` command is used for the resource-only repack, avoiding
another native compile. Corrected staging contains 15 application modules, 948
worker files and 17,119,873 worker bytes. Worker verification passed in
`artifacts/release-worker-verification/1795628313355`; resource-only bundling exited 0.

The final installed artifact audit passed in `artifacts/release-audit/1795628674761`:
964 files, 124,445,614 bytes, unchanged native host and sidecars. The final NSIS
installer is 29,802,831 bytes, SHA-256
`e348bbde9b7acfb5f49af35bb33ed4e5635bcdcd0216e3e5a5dc72e453953e9a`.
The installed authenticated discovery request returned HTTP 200 in 2,532 ms:
Edge and Chrome detected, Chromium unavailable. Direct bundled CLI took 201 ms.
Native UI evidence `artifacts/release-ui/1795628685118` reached Coordinator ready
(11,598 ms observation upper bound), passed the process audit, and displayed
`Microsoft Edge — detected` in the expanded Browser channel control. Normal close
exited 0. The sandbox denied one accessibility-script read; its approved retry
succeeded without changing execution policy. Original native profiles were restored
and qualification data archived with the separate 7C profile scope.

The full three-mode regression above precedes this worker-only discovery correction.
Final verification covered resource integrity, worker loading, installed discovery
and native UI startup/close; it did not repeat the unchanged three-mode suite.

No passing CI or native Unix result is claimed. `git remote -v` returned no remotes;
the workflow cannot execute here without an authorized remote/runner.

## Remaining native qualification

The user reviewed 7C source preparation and authorized a Windows 10-only 7D
qualification. See [Phase 7D](PHASE-7D-IMPLEMENTATION.md). The following native
platform work remains open and is outside the scope of that milestone.

1. Complete Unix containment, then run the
   [native ownership tests](TESTING.md#unix-browser-ownership-verification). Do not
   disable Chromium sandboxing to make Ubuntu AppArmor/user-namespace policies pass;
   use supported browser packaging and document any required approved OS policy.
2. On macOS ARM64 and x64, build and inspect the app/DMG, install normally, verify
   WKWebView, bundled Node, first launch, all modes, report/workflow storage,
   restart recovery, resource sampling, file dialogs and exports. Qualify signed
   nested Node/sidecars, hardened runtime and required Node JIT entitlements before
   Developer ID signing/notarization. Signing nested executables changes their
   hashes: regenerate the runtime manifest after nested signing and before signing
   the outer bundle, then audit that exact candidate. No Gatekeeper bypass or
   notarization claim.
3. On Ubuntu 24.04 x64, build/install the DEB as an ordinary user application with
   its declared OS prerequisites; verify native paths, permissions, WebKitGTK,
   sandboxed browser launch, three modes, reports, recovery, dialogs and cleanup.
4. On Windows 11 x64, install the actual candidate and verify WebView2, discovery,
   three modes, reports/exports, Stop, forced cleanup and shutdown independently.
5. Run prepared CI only after separate authorization supplies a remote/executor.
   Windows Server CI compilation does not qualify Windows 11 desktop behavior.
6. Review target-specific notice gaps and covered-source obligations from each
   actual staged inventory. macOS/Linux notices and native system library licensing
   are unqualified; archived Windows supplements alone cannot close those gates.

Reference requirements: [Playwright platforms](https://playwright.dev/docs/intro),
[Tauri native distribution](https://v2.tauri.app/distribute/).

## Reproduction

Use [Testing](TESTING.md) for the exact native preparation and verification commands.
Every target needs its own native toolchains for building; installed applications
must need only the bundled runtime and documented OS/browser prerequisites.
No high-volume benchmark is part of this milestone.

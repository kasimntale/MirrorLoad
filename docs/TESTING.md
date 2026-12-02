# Testing strategy

## Phase 7E focused installed usability

When only docs and external test harnesses change, match the installer SHA-256
in [candidate integrity](RELEASING.md), audit the installed artifact and reuse the
passing [Phase 7D evidence](PHASE-7D-IMPLEMENTATION.md). The local check below
uses the normal installed application and a temporary per-user profile. It
saves a fixture-only JSON export inside the ignored test artifact directory.

```text
node scripts/audit-release-artifact.mjs <install> <installer>
node scripts/release-launch.mjs <install> --close-after-audit --verify-keyboard --verify-beta
node scripts/release-launch.mjs <install> --close-after-audit --verify-guided-keyboard
```

Use the 7D profile helper to prepare and restore a temporary profile as shown
below. Close all qualification processes before restoring. Keep artifacts local.

## Phase 7D Windows candidate

Use `node scripts/stage-release.mjs`, `node scripts/verify-release-workers.mjs`,
`node scripts/verify-release-rejection.mjs` and `node scripts/release-build.mjs`.
When the frontend build output already matches the source, `--skip-frontend`
reuses it. Changes to the Rust host or its dependency lock require a full
native release build.

Install the unsigned NSIS package in an isolated out-of-repository directory.
Verify the exact install with `node scripts/audit-release-artifact.mjs <install>
<installer>`. The strict harness exercises the actual release components using
its loopback fixture and separate native process identities.

```text
node scripts/release-runtime-acceptance.mjs <install> --strict-stop
node scripts/release-runtime-acceptance.mjs <install> --closure-timeout-only
node scripts/release-launch.mjs <install> --close-after-audit --verify-keyboard
node scripts/release-launch.mjs <install> --close-after-audit
node scripts/release-startup-cycles.mjs <install>
```

The runtime harness defaults to Edge and accepts `--channel=chrome` when that
stable channel is detected. The closure-only option suspends one sampled owned
browser root and leaves the installed worker responsive to the Stop command.
Scope UI work with `release-test-profile.ps1 -Mode
prepare -Scope 7D` and restore with `-Mode restore -Scope 7D` after all app
processes exit. The keyboard check uses a separate profile with one authorized
fixture session and a 512 MiB configured reserve. Retain each run's artifacts
and report startup, Stop, fault and resource observations for this candidate.

For startup qualification, prepare a fresh 7D profile once and run the cycle
driver without concurrent compilation. It runs ten serial launches against the
same profile and records host, coordinator spawn, coordinator ready and UI
ready timestamps. The 45-second UI observation window remains the gate. The
driver retains failures and stops early if owned-process cleanup cannot be
confirmed. Restore the original profile before starting the final installed
runtime regression.

## Phase 7C native targets

Select the native machine: Windows x64, macOS 14+ ARM64 or x64, or Ubuntu 24.04 x64.
Use pinned Rust 1.99.1, Go 1.27.4, the npm lockfile and native build prerequisites.
Installed users do not need these development toolchains. Linux ARM64 is excluded.

```text
npm ci
node --test scripts/release-platform.test.mjs engines/browser/discovery.test.ts
npm run typecheck
npm run browser:typecheck
npm test
npm run build
npm run coordinator:test
npm run coordinator:build
npm run coordinator:smoke
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
node scripts/stage-release.mjs
node scripts/verify-release-workers.mjs
node scripts/verify-release-rejection.mjs
node scripts/release-build.mjs --skip-frontend
```

Staging checks or explicitly downloads only the exact native Node archive and
extracts it afresh. Every archive must match its pinned official SHA-256. Windows
also requires valid Node Authenticode. Staging archives the previous generated
worker tree; delete old build artifacts manually only after review if disk space
is needed. Native Cargo metadata provides that target's notice input graph.
Worker verification hashes the inventory and executes real bundled modules/SQLite
without developer PATH. It does not qualify browser sandboxing or an installed UI.

`node scripts/cross-compile-coordinator.mjs` builds the Go coordinator for Linux
x64 and macOS x64/ARM64. These are compiler checks only, not native Rust builds,
packages or runtime verification. `.github/workflows/ci.yml` prepares native
checks and packages without uploads or publication; it has not executed for 7C.

Windows: retain the Phase 7B installer/profile isolation procedures below and run
one current installed three-mode regression. Use the profile helper with
`-Mode prepare -Scope 7C` and matching `-Mode restore -Scope 7C` so previous 7B
evidence and profile archives are preserved. macOS: install the real app through
normal OS protections; test native permissions, WKWebView, storage and dialogs.
Linux: install the DEB on Ubuntu 24.04 with WebKitGTK 4.1/GTK/Zenity and an installed
supported browser, keeping sandboxing enabled. Never use Windows harness execution
or mocked APIs as macOS/Linux acceptance evidence.

Unix production browser modes currently reject before spawn because detached
browser ownership is incomplete. Complete and natively test containment before
attempting browser acceptance. Track results in the
[Phase 7C platform matrix](PHASE-7C-IMPLEMENTATION.md).

### Unix browser ownership verification

On each native Unix target, use an isolated profile, a loopback fixture and an
unrelated sibling process. Retain process identities during launch so the check
can still observe browser descendants after their parent exits. Record Stop or
shutdown latency and the observed exits independently of the reported outcome.

| Scenario | Expected observation |
| --- | --- |
| Normal Stop in Mirror and Guided playback | Target traffic stops, owned processes exit, and the completed cleanup and cancellation agree with the durable report. |
| Cancel during startup | In-flight allocation is canceled and any browser or worker already created exits within the cleanup deadline. |
| Suspend the browser worker and request Stop | Bounded forced cleanup terminates the owned browser and worker. The report records a failed outcome after cleanup is confirmed. |
| Crash the worker, then test coordinator and host crashes separately | Each fault leaves no owned browser group running. Any report still unfinished at restart becomes interrupted and retains its last persisted counters. |
| Block report persistence during Stop | Process cleanup remains bounded. The UI surfaces the persistence failure and any recovered report reflects only committed observations. |

Check the sibling survives every fault. Keep Chromium sandboxing enabled and
record separate results per operating system and architecture.

## Phase 7B production qualification

Use `node scripts/stage-release.mjs`, then
`node scripts/verify-release-workers.mjs` and `node scripts/release-build.mjs`.
The release driver builds the frontend from the repository root and uses the
absolute Tauri release config. `--skip-frontend` is only for packaging retries
when no frontend input changed. Do not substitute the debug desktop driver.
For worker/resource-only changes with the native host and frontend unchanged,
`node scripts/release-build.mjs --skip-frontend --bundle-only` uses Tauri's bundle
command against the already-built host. Never use it after Rust/frontend changes.
Audit the installed host, sidecars and resource hashes after every repack.

After installing outside the repository, run
`node scripts/release-runtime-acceptance.mjs <installation-directory>` for the
normal authenticated production coordinator protocol and real bundled workers.
Test data lives outside the repository under the qualification directory. The
driver removes development tools from child PATH and injects environment canaries
which production must discard. It does not enable acceptance hooks or debug ports.

Use `scripts/release-test-profile.ps1 -Mode prepare` before native UI tests and
`-Mode restore` after all test processes exit. This archives original native
directories, uses fresh temporary profiles, and preserves both originals and
qualification data. Never bypass its path or running-process guards.
`node scripts/release-launch.mjs <installation-directory>` launches the actual
production host and records UI Automation readiness/idle measurements.
`scripts/release-ui.ps1` drives observed accessibility controls; no release-only
test command or WebView debugger is added. External fault helpers accept only
identified installed Node processes. Final contents/hashes/notices are checked by
`node scripts/audit-release-artifact.mjs <installation-directory> <installer>`.

Actual outcomes and retained failures: [Phase 7B](PHASE-7B-IMPLEMENTATION.md).

## Existing focused and development checks

Standalone closure reproduction: after coordinator build, on Windows run
`apps/desktop/src-tauri/binaries/mirrorload-coordinator-dev.exe --supervise-browser-worker scripts/playwright-close-repro.mjs`.
It uses neither Tauri nor the coordinator API; the wrapper provides containment.
MIRRORLOAD_CLOSE_CASE selects empty, page, contexts, ordered or crash. The default
is empty; disconnect additionally disrupts the owned browser transport. Cases use
static DOM and no target traffic. Unique artifacts under
artifacts/playwright-close distinguish protocol disconnect, process exit, stdio
closure and close settlement with a four-second close deadline.

`node scripts/review-license-files.mjs` inventories top-level notice files from
cached Windows Cargo metadata matched against Cargo.lock, installed non-dev npm
lock entries, and local Node/Go distributions. It writes hashes and relative notice
names under ignored artifacts/license-review. Missing files are review gaps; this
is not a legal clearance, complete nested-notice inventory or release SBOM.

## Phase 7A reliability audit

`node scripts/browser-lifecycle.mjs` runs bounded serial failure scenarios against
one worker, with unique diagnostic directories, fixed-stage lifecycle events,
process/pipe close events, fixture quiescence and sampled PID/creation-time checks.
Pass a comma-separated scenario list for a focused run; repeated names retain
separate directories. No raw Playwright debug stderr is collected. Scenarios include
normal, navigation, dom, startup, crash, order, queue, ingress, cancel, slow-close,
lost-ack and worker-exit. The intentionally stuck/lost-ack scenarios must fail closed
with forced termination; that is distinct from an unexpected order-scenario failure.

`node scripts/native-fault-matrix.mjs` uses temporary native profiles, real fixture
reports and saved workflows, storage locks and explicit test-only Node preload
faults. Optional comma-separated scenarios include host-termination, cancel-startup,
coordinator-browser-crash and host-browser-crash. It never changes user data.
The reserve-denial case uses actual hardware measurements with a deliberately
oversized reserve; it does not exhaust host memory. Run after a current debug build.
`node --test engines/browser/shutdown.test.ts` checks Stop reentry and diagnostic
failure isolation without pretending to be native/browser execution.

`node scripts/audit-locked-advisories.mjs` requires the local Windows-filtered Cargo
metadata artifact and network access to OSV. It performs version matching, not
govulncheck reachability analysis. Record failed endpoint access and matched
advisories. It installs no tools. See [remediation evidence](PHASE-7A-REMEDIATION.md).

Run `node scripts/native-startup-cycles.mjs` after rebuilding the coordinator.
It performs ten debug launches, checks reporting readiness, samples owned process
identities and waits at most five seconds for those identities to exit. Artifacts
are isolated under artifacts/startup-cycles. The PowerShell policy option is local
to the helper process, not a machine policy change. Record failed attempts too.
The test does not cover unobserved transient children or qualify installed releases.

Go tests include `TestReportingShutdownDuringInitialization` (real Node protocol
double, synchronized pending initialization) and `TestBrowserEarlyExitDiagnostic`
(real worker process exits 23 without traffic). Run `npm run coordinator:test`,
`npm run coordinator:build`, `npm run coordinator:smoke` and browser lifecycle checks.
See [audit evidence and gaps](PHASE-7-RELEASE-AUDIT.md) before making readiness claims.

## Phase 6 verification

See [the reporting guide](PHASE-6-IMPLEMENTATION.md#verification-and-limitations).
Run `node --test engines/browser/report.test.ts` and the isolated local fixture
integration `node scripts/report-integration.mjs`. Native smoke harnesses additionally
assert durable report counters and export generation. Native dialog acceptance is
separate. Keep builds out of overhead trials and preserve failed-run evidence.

## Phase 5 verification

Run the existing Phase 1-4 checks below. New tests cover resource pressure,
hysteresis, telemetry expiry, ramp validation, stale sampler IDs, authentication
and disjoint request-failure categories. Native acceptance must also verify live
feedback and responsive Stop. Opt-in measurements and definitions are in
[PHASE-5-IMPLEMENTATION.md](PHASE-5-IMPLEMENTATION.md). Run measurements serially,
separately from builds. The HTTP harness starts a fresh owned fixture per tier,
enforces a host reserve and stops progression on failed admission or counters.
The browser harness verifies new children disappear after Stop, distinguishing
the coordinator's existing console helper. Windows process sampling uses a
process-scoped PowerShell policy exception, never a machine-policy change.

For sustained HTTP evidence use `node scripts/http-benchmark.mjs 180`: 50 ms
session ramp, 30-second warm-up, 180-second steady interval and 30-second cooldown.
All traffic is explicitly granted to the owned loopback fixture and capped at
100 RPS. Stop on the first unsafe/rejected tier. Do not run browser tests or builds
concurrently with measurements. Three desktop baseline cycles each sample 60 seconds
of idle time. Keep failed artifacts; never accept an old lifecycle assertion file
whose run ID differs. Browser diagnostic logs are local ignored files and must not
be treated as product logging or published without review.

## Phase 2 verification

Use the complete Phase 1 check sequence below. `npm run coordinator:test` now
executes real local HTTP integration tests for 10 and 50 sessions, independent
cookies/navigation, metric reconciliation, scope/redirect/private-address denial,
timeouts, response limits, rate/concurrency/pacing, cancellation and parent shutdown.
`npm test` covers New Test authorization gating, config validation, command errors,
Start/Stop, cancellation during preparation, lost-start-response recovery, live
status and session overview. Rust integration also exercises actual framed HTTP
commands through the native bridge. On constrained hosts use
`npm test -- --maxWorkers=1`; do not run parallel native compilations unnecessarily.

After building the embedded debug app and current coordinator, run
`node scripts/native-smoke.mjs` on Windows. It now drives the real New Test form,
starts ten users, inspects independent fixture cookie/request evidence, checks
Live Sessions, exercises Stop and verifies no further fixture requests, then
closes the app during another running test. It also retains Phase 1 navigation,
settings/restart and narrow-layout checks. Results/screenshots stay in ignored
`artifacts/native-smoke`. No Playwright engine is required.

For detailed Go traffic evidence, run `npm run coordinator:test -- --verbose`.
CI adds `go test -race ./...` on Linux/macOS; local Windows MSVC does not supply
the GCC-compatible C toolchain required by Go's race detector. Do not install one
merely for this phase. CI configuration is not evidence of a CI run.
See [PROGRESS.md](PROGRESS.md) for observed outcomes and
[PHASE-2-IMPLEMENTATION.md](PHASE-2-IMPLEMENTATION.md) for measurement boundaries.

## Phase 1 checks

From the root run `npm ci`, `npm run check:docs`, `npm run typecheck`, `npm test`,
`npm run build`, `npm run coordinator:test`, `npm run coordinator:build`, and
`npm run coordinator:smoke`. The coordinator build must precede Rust integration tests.

Run `cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml`,
`cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml -- --check`, and
`cargo clippy --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -- -D warnings`.
Then `npm run desktop:build -- --debug` produces a native debug no-bundle build.
Omit `-- --debug` for an optimized release build; that configuration remains
separate from the locally verified debug milestone.

On Windows, build an embedded debug UI with `cargo build --locked --features
custom-protocol --manifest-path apps/desktop/src-tauri/Cargo.toml` after the frontend
and coordinator builds, then run `node scripts/native-smoke.mjs`. This opens the
actual Tauri WebView2 application with an isolated config/profile and temporary
loopback debugging port. It checks navigation, native hardware, authenticated
coordinator readiness, persistence across restart and graceful child shutdown.
Artifacts remain ignored under `artifacts/native-smoke`. No global debugging
settings are changed. This is application testing, not the browser execution engine.

Keyboard smoke uses complete CDP Tab/Enter events and asserts heading focus after
navigation. The 600-pixel layout check verifies no page-wide horizontal overflow;
navigation itself can scroll horizontally. Actual Settings-form input/save is
checked against native persistence before restart. Manual screen-reader and
platform-specific accessibility qualification remain unperformed.

Unit tests use explicit fixtures; only the native smoke demonstrates real UI/host
integration. CI defines Windows, macOS ARM64/x64 and Linux build jobs but has not
run without a remote. Record actual results and limitations in [PROGRESS.md](PROGRESS.md).

## Phase 0 verification

Run `node scripts/check-docs.mjs` from the root. It uses Node built-ins only and
checks required documents, relative Markdown file links, UTF-8 decoding, conflict
markers, trailing whitespace and editor configuration. The Phase 0 scaffold ban
was removed for authorized Phase 1. It does not test remote URLs, render Markdown,
or verify product behavior.
Review prose manually for scope, truthful claims, threat boundaries and ADR consistency.
Record results in [PROGRESS.md](PROGRESS.md).

## Future test layers

| Layer | Tool direction | Evidence |
| --- | --- | --- |
| Domain/unit | Go testing, Rust tests, TypeScript unit runner selected with UI | Validation, clocks, budgets, lifecycle, histogram arithmetic and pure transforms |
| Contract | Shared versioned fixtures | TS/Go decode agreement, errors, unsupported versions, idempotency, reconnect |
| Integration | Go httptest/local fixture and real sidecars | Real HTTP, cookie isolation, DNS/scope policy, cancellation, persistence failures |
| Browser | Playwright fixture tests | Actual DOM/storage/network outcomes and independent contexts |
| Desktop | Native smoke automation where supported plus manual checks | Tauri IPC, lifecycle, installers, keyboard and screen reader behavior |
| Performance | Go benchmarks/profiles and controlled harness | Sustained actual load, resource use, cleanup and target reconciliation |

Use deterministic clocks/random seeds for scheduler unit tests. Keep E2E focused
on critical user journeys; test parser/policy edge cases at unit/integration level.
Use roles/labels first, stable test IDs when necessary; no arbitrary sleeps or
coordinate-only assertions. Wait for observable conditions with deadlines.
Mocks isolate unit failures but never count as real workload or integration evidence.
Retain failure artifacts with redaction; do not retry failures into a green report.

## Required fixture behaviors

Loopback-only controlled HTTP/HTTPS fixtures with per-run reset and event ledger:
cookie echo, independent logins, relative links, query/fragment duplicates, malformed
HTML, redirects including a second trap origin, path deny rules, slow headers/body,
large/compressed bodies, dropped connections, status errors and cancellation.
The trap counts attempted out-of-scope requests. DNS rebinding/private-address
policy gets a controlled resolver/dialer test; it must not contact metadata services.

Browser fixtures add SPA navigation, buttons, text input, forms, selects, checkboxes,
scrolling, frames, popups, console errors, workers, service workers and WebSockets.
Check per-context cookies/local/session storage; ambiguous locators must fail.
Workflow outcomes assert fixture state, not only resolved Playwright calls.
Destructive fixture actions are harmless simulated endpoints and must be blocked
unless explicitly configured under the product's workflow authorization policy.

## Safety and resilience acceptance

- Missing/expired authorization and unapproved origins block before dispatch.
- Reject malformed/oversize commands, invalid tokens, hostile Host/Origin and
  incompatible protocol versions. Credential canaries must not reach logs/exports.
- Stop during startup, pacing, navigation, response streaming and queue saturation.
  Initial target: cease dispatch immediately after stop is observed; quiesce within
  5 seconds, force cleanup by 10 seconds. Measure these as acceptance targets.
- Crash host/coordinator/browser independently; leases stop activity, children are
  reaped and incomplete runs are reported. No automatic workload restart.
- Slow UI, event gaps, full queues, unavailable telemetry and disk exhaustion have
  visible outcomes and bounded memory. Final counters reconcile after reconnect.
- Test migrations and consistent backup/restore before any destructive DB upgrade.

## UX and native platform verification

Keyboard-only start/stop, focus recovery, readable errors, retained form inputs,
color-independent status, reduced motion and screen-reader labels. Target WCAG
2.2 AA; automated checks supplement manual keyboard/screen-reader review.
Test minimum supported desktop size, resized windows, text scaling and both themes.
Unavailable engines are clearly unavailable, with no fake controls or metrics.

Record OS version, architecture, dependency/browser revision, packaging format,
mode and native runtime outcome. Frontend Playwright tests do not prove Tauri
webview behavior; cross-compilation does not prove native operation. Native
macOS/Linux tests require those environments. Windows 10 conflict is an explicit gate.

## CI evolution

Phase 1 adds GitHub Actions for docs, formatting, types, units, native build smoke
and secret/dependency checks as packages appear. Phase 2 adds Go test/vet/race where
supported and contract/integration jobs. Phase 3 adds pinned Chromium integration.
Phase 7 qualifies native installers and release artifacts. Pin action SHAs and
toolchains; cache by lockfile; use least-privilege tokens. No target load tests in
ordinary PR CI. Dedicated performance jobs use controlled fixtures and preserve
machine metadata. Required checks must be configured on the actual remote before
claiming branch protection. No remote or CI run exists in Phase 0.

## Phase 3 local browser tests

See [Phase 3 verification](PHASE-3-IMPLEMENTATION.md#verification). Run
`npm run browser:typecheck`, `npm run browser:test`, then build the coordinator and
run `npm run browser:integration`. Tests use sandboxed Edge and the owned fixture.
Run `node scripts/native-browser-smoke.mjs` after a debug desktop build for actual
master actions, worker DOM/storage, server counters, intentional timeout/partial
failure, Stop and shutdown. Evidence stays in ignored artifacts. Run
`node scripts/native-smoke.mjs` for earlier-phase regression. The Windows frontend
fork pool timed out before assertions; use
`npm test -- --pool=threads --maxWorkers=1` as the verified local workaround.

The final frontend suite has 18 tests, including Stop before launch creation and
Stop before a delayed launch response. Run it without concurrent native compilation
on constrained Windows hosts. `npm run browser:lifecycle` tests actual startup
failure, browser crash, serial action order, worker queue overflow and master ingress
overflow, one worker at a time. Test artifacts must match the current run ID; stale
passing files are not accepted. Native acceptance also checks observed Chromium
process IDs have exited after Stop.

## Phase 4 workflow tests

Run `npm run workflow:test` for SQLite restart/CRUD/revision/malformed-record and
workflow/distribution schema tests. Frontend tests include the workflow editor.
`node scripts/guided-integration.mjs` uses actual managed Edge, recording, validation,
isolated playback and missing-selector failure. It waits for measured memory
headroom and only selects two workers when appropriate.

After `npm run desktop:build -- --debug`, run
`node scripts/native-guided-smoke.mjs` on Windows for actual desktop recording,
save/restart/reopen, reauthorization, validation, two workflows, execution and Stop.
Test-only hooks require MIRRORLOAD_GUIDED_ACCEPTANCE=1 and local-fixture scope;
release native hosts remove the hook variable. They produce DOM/storage evidence
under ignored artifacts and are not reachable through a product command.
Run native Phase 1/2 and Phase 3 smoke scripts separately as regressions.

Phase 6 additional native failure check:
`node scripts/native-guided-failure.mjs` saves a controlled local workflow with
a missing element, runs real Chromium validation, then reconciles failed workflow
and action counters with SQLite and all export generators. Run native harnesses
sequentially after compilation, with available-memory admission enforced.
The report integration harness also injects a SQLite transaction abort and verifies
explicit save failure plus responsive Stop; this is not a physical disk-full test.
Report storage tests additionally cap the SQLite pager to produce SQLITE_FULL and
check committed data plus recovery after capacity restoration. A separate closed
database copy/restore test verifies exact records and retention policy. Neither
test fills the host disk or claims live-database file-copy backup support.

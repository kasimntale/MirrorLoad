# Architectural decision register

[ADR-020](adr/020-windows-startup-overlap.md) records Windows startup ordering
and separate native and UI readiness timestamps.

[ADR-019](adr/019-windows-beta-shutdown-and-runtime.md) records browser Stop
ownership and the installed worker path boundary.

[ADR-017](adr/017-windows-production-staging.md) implements the authorized Windows
production sidecar/resource layout and installed qualification boundary.

[ADR-015](adr/015-release-runtime-and-shutdown.md) records the Phase 7A packaging
design and verified reporting shutdown correction; packaging implementation is deferred.

[ADR-014](adr/014-local-reporting.md) records Phase 6 bounded SQLite reporting,
measurement separation, privacy and native export adapters.

[ADR-013](adr/013-measured-performance-and-resource-feedback.md) records Phase 5
profiling, bounded local measurements and native resource-feedback decisions.

Phase 2 implementation: [ADR-010](adr/010-independent-http-execution.md) records
the HTTP engine, authorization proof, native admission, bounded aggregation and
long-poll progress transport. Earlier entries retain their historical status.

Date: 2026-10-27. Accepted means a Phase 0 design decision, not tested implementation.
Revisit by adding a superseding decision, preserving the original rationale.

## ADR-001 — Local desktop and separate engines

Status: Accepted for design; platform feasibility gates remain open.

Context: HTTP concurrency and interactive browsers have different runtime costs.
Options: Electron plus Go; Tauri plus Go/Node; Go-only UI and browser bindings.
Decision: Tauri 2 with React/TypeScript/Vite/Tailwind, Go coordinator/HTTP engine,
and on-demand Node/Playwright Chromium worker. Tauri owns OS lifecycle only.
Consequences: avoids running the browser worker during HTTP-only tests, but adds
Rust, Go and Node toolchains and multiple packaged artifacts. No memory advantage
is claimed until measured. Electron would simplify a shared JS runtime but does
not remove isolated Chromium workload costs. Unofficial Go browser bindings add
an avoidable integration dependency.

[Tauri prerequisites](https://v2.tauri.app/start/prerequisites/) require platform
native tooling and webviews. [Sidecar documentation](https://v2.tauri.app/develop/sidecar/)
requires platform-specific binaries. Bundle the browser runtime; do not require
users to install Node or Go. Chromium installation/offline distribution, signatures,
licenses and version coupling need Phase 3/7 validation.

## ADR-002 — Authenticated local protocol

Status: Accepted for design.

Context: loopback services are reachable by other local processes and potentially
hostile websites. Options: unauthenticated localhost, pipes only, authenticated
HTTP/WebSocket behind host IPC.
Decision: host IPC plus authenticated HTTP control/WebSocket events; inherited
bootstrap pipes keep tokens out of frontend, URLs and process arguments.
Consequences: cross-language diagnosability and testable contracts, with added
authentication, origin checks, reconnect, versioning and child-cleanup work. Local
malware with equivalent OS privileges remains outside the isolation guarantee.

## ADR-003 — One coordinator and one persistence owner

Status: Accepted for design; SQLite driver selection deferred to its implementation.

Context: independently writing engines risk divergent state and database contention.
Options: database per engine, shared multi-writer DB, coordinator as single writer.
Decision: Go owns run lifecycle and SQLite writes, with bounded in-memory aggregation
and periodic durable snapshots. No remote services or event-bus framework.
Consequences: simpler reconciliation; coordinator failure ends the run and may
lose metrics since last flush. Backups, migrations and interrupted-run recovery
must be verified. [SQLite WAL](https://www.sqlite.org/wal.html) supports concurrent
readers but still needs checkpoint management and local storage. A Go SQLite
driver must be evaluated for CGO/build burden, footprint and license before pinning.

## ADR-004 — Explicit safety policy before traffic

Status: Accepted for design.

Context: same-origin URLs can still trigger state changes or redirect out of scope.
Decision: authorization evidence, immutable run scope, path exclusions, bounded
rate/concurrency, validated redirect/dial destinations and fail-closed admission.
Automatic navigation is approved GET only. Explicit workflows govern writes.
Consequences: some websites cannot be explored automatically. GET is not proof of
non-destructiveness. Browser routing containment requires adversarial fixtures;
strict guarantees await evidence. No evasion features or arbitrary workflow code.

## ADR-005 — Dependency reproducibility without premature pinning

Status: Accepted.

Context: Phase 0 has no runtime application and should not install its dependencies.
Decision: dependency-free documentation check now; npm workspaces only when JS
packages exist, Cargo.lock and go.mod/go.sum when introduced. Pin tested toolchain
and dependency versions then, including Playwright's matching Chromium revision.
No monorepo orchestrator initially. Audit licenses, vulnerabilities and maintenance
before adoption; verify binary checksums and pin GitHub Actions by commit SHA.
Consequences: Phase 0 establishes stack suitability, not a resolved reproducible
application build. [Vite requirements](https://vite.dev/guide/) must be rechecked at
pinning. Node 24 is the intended development baseline, not yet a packaged runtime pin.

## ADR-006 — Honest platform capability matrix

Status: Accepted reporting policy; Windows 10 browser support unresolved.

Context: Windows 10 is required by the product. Current
[Playwright requirements](https://playwright.dev/docs/intro#system-requirements)
list Windows 11+, macOS 14+, and selected Debian/Ubuntu releases. This development
host is Windows 10. Tauri shell compatibility does not establish Playwright support.
Options: current stack with mode-specific support; maintain an older browser stack;
change product support requirements with owner approval.
Decision: preserve all requested targets and explicitly record the conflict.
Do not pin obsolete dependencies merely to make an unsupported OS appear supported.
Before Phase 3, produce a supported dependency solution or request a product-scope
decision. Do not silently drop Windows 10 or claim that a successful smoke test
overrides upstream support. Phase 1 may validate the shell independently.

| Target | Phase 0 evidence | Required release evidence |
| --- | --- | --- |
| Windows 10 x64 | Host inspected; browser dependency conflict | Supported runtime plan plus shell/HTTP/browser native tests, or approved scope change |
| Windows 11 x64 | Upstream browser target only | Native install, run, stop, cleanup, uninstall |
| macOS ARM64 | Upstream platform family only | Signed native package, browser launch, permissions, offline test |
| macOS x64 | Conditional product target | Dependency availability and native runtime evidence |
| Linux x64 | Specific distributions upstream only | Chosen distro/libc/webview baseline and native runtime evidence |
| Linux ARM64 | Future target | Separate future qualification |

## ADR-007 — Measured budgets and metric semantics

Status: Accepted for design.

Context: configured users alone cannot establish generated load or hardware capacity.
Decision: separate admission, active sessions, in-flight work and effective rates;
adaptive budgets with hysteresis; bounded histograms and diagnostic retention.
Consequences: reports disclose adaptive reductions, missing samples, histogram
precision and closed-loop limitations. Capacity targets stay unverified until the
[benchmark protocol](BENCHMARKS.md) passes. No fixed users-per-GB promise.

## ADR-008 — Browser-runtime strategy after Phase 1 preflight

Status: Proposed strategy; native evidence and Windows 10 automation support unresolved.
Date: 2026-10-27.

Context: [Chrome's Windows requirements](https://support.google.com/chrome/a/answer/7100626)
still list Windows 10 for Intel systems, while current
[Playwright requirements](https://playwright.dev/docs/intro#system-requirements)
list Windows 11+. Chrome support does not establish support for Playwright's
bundled Chromium build or automation on Windows 10.

Decision: retain Windows 10 as a product target, validate the Tauri/WebView2 shell
independently in Phase 1, and keep browser modes unavailable until Phase 3. Prefer
maintained Playwright releases paired with their matching Chromium revisions and
native capability checks. Evaluate a maintained installed Chrome/Edge channel on
Windows 10 only as a separately qualified candidate, not a supported solution by
assumption. If upstream automation support remains absent, bring the support gap
back for an explicit product decision before shipping browser modes. Do not silently
drop the target or pin obsolete Playwright/Chromium releases.

Consequences: no browser dependency is needed for the Phase 1 application runtime;
browser-based UI tests may need a supported test host. A legacy browser fork would
create security-patch and maintenance obligations and is not approved. Native
Windows 10, Windows 11, macOS and Linux runtime evidence must be recorded separately
from CI build results. No builds or runtime tests were performed during preflight.

## Phase 7C native release preparation

[ADR-018](adr/018-native-release-targets.md) preserves the Windows release design,
adds native runtime/package recipes, and records the unresolved Unix containment
implementation gate separately from missing native testing.

## Phase 0 source review

Phase 1 implementation decisions are recorded in
[ADR-009](adr/009-phase-1-foundation.md). Earlier decisions remain the design history.

Official documentation above was consulted 2026-10-27. Additional implementation
references: [Go HTTP](https://pkg.go.dev/net/http),
[Playwright network interception](https://playwright.dev/docs/network), and
[Go installation](https://go.dev/doc/install). Go supports reusable clients and
transports; independent session state still belongs to MirrorLoad. Browser network
interception has service-worker caveats and is not treated as proof of total egress
containment. These are design inputs, not runtime tests.

## Phase 3 decision

[ADR-011: Managed browser windows and bounded mirroring](adr/011-master-browser-runtime.md)
selects an on-demand Playwright worker, two shared Chromium instances, a Go request
gate, isolated contexts and bounded ordered replay. Windows 10 qualification is
experimental and tied to actual installed Edge tests.

## Phase 7A process ownership

[ADR-016](adr/016-reporting-failure-precedence-and-finalization.md) records causal
reporting errors, nonblocking initial persistence, and terminal reports gated by
owned cleanup. It distinguishes reproduced defects from missing historical evidence.

Phase 7A's [ADR-015](adr/015-release-runtime-and-shutdown.md) now records Windows
lifetime Jobs at host, coordinator and browser-run failure boundaries. Qualification
is partial; retained graceful-close failures are not relabeled as repaired.

## Phase 4 implementation

[ADR-012](adr/012-guided-workflows.md) records the workflow schema, SQLite adapter,
validation integrity, independent scheduling and safety checks for edited actions.

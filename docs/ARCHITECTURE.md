# Architecture

Phase 7C adds native release target recipes, resource validation and shared browser
discovery. Unix browser ownership is incomplete and production launch fails closed;
the existing Windows Job Object implementation remains. See
[ADR-018](adr/018-native-release-targets.md) and the separate native/build/package
statuses in [Phase 7C](PHASE-7C-IMPLEMENTATION.md).

Phase 7B implements the selected bundled Node runtime and compiled worker module
tree, with absolute native resource paths and architecture-matched sidecars.
Windows optimized packaging and focused installed acceptance passed on the local
experimental Windows 10 host. Broader reliability/platform qualification is not
implied by that scope. See
[ADR-017](adr/017-windows-production-staging.md),
[implementation evidence](PHASE-7B-IMPLEMENTATION.md) and
[runtime inventory](RELEASE-RUNTIME-DEPENDENCIES.md).

Phase 6 adds a coordinator-owned Node SQLite reporting adapter, separate from the
browser runtime/workflow library. Native paths and authenticated IPC are preserved.
See [ADR-014](adr/014-local-reporting.md) and [Phase 6](PHASE-6-IMPLEMENTATION.md).
Earlier future-tense reporting descriptions preserve design history; current
verified results are in PROGRESS.

Phase 5 adds measured discovery allocation reduction, configurable bounded HTTP
ramp-up, native resource feedback with admission hysteresis/expiry, and explicit
failure categories. Recording no longer creates unused playback workers; mirror
and playback keep fresh isolated contexts. See
[ADR-013](adr/013-measured-performance-and-resource-feedback.md) and the
[Phase 5 guide](PHASE-5-IMPLEMENTATION.md). Earlier descriptions retain their history.

Current implementation includes the native shell, independent HTTP engine, managed
browser mirroring and Phase 4 guided workflows. Workflow SQLite storage is separate
from the still-planned durable test history. See the Phase 4 section and ADR-012
below; earlier phase descriptions retain their historical context.

Phase 2 adds Independent User Mode to the Phase 1 React/Tauri shell, hardware,
resource profiles, JSON settings and authenticated Go coordinator. The runner
owns real HTTP sessions, scope, scheduling and measured results. See
[PHASE-2-IMPLEMENTATION.md](PHASE-2-IMPLEMENTATION.md) and
[ADR-010](adr/010-independent-http-execution.md) for the implemented boundaries.
See [COMMUNICATION.md](COMMUNICATION.md) for the implemented contract and
[PHASE-1-IMPLEMENTATION.md](PHASE-1-IMPLEMENTATION.md) for resource and storage semantics.
Actual verification is recorded in [PROGRESS.md](PROGRESS.md).

The remaining sections preserve the broader product architecture baseline.
HTTP execution and native adaptive feedback are implemented; WebSocket transport
and SQLite test history remain future designs. Phase 3 implements the browser worker described
in the Phase 3 section below. Phase 2 uses bounded,
authenticated long-poll snapshots rather than WebSockets. Decisions:
[DECISIONS.md](DECISIONS.md).

## Processes and ownership

| Boundary | Responsibility | Must not own |
| --- | --- | --- |
| React UI inside Tauri | Configuration, views, accessible monitoring | Target networking, secret persistence, scheduling |
| Rust Tauri host | App lifecycle, native paths, capabilities, secret-store adapter, child supervision | Virtual-user logic |
| Go coordinator/load sidecar | Authoritative run state, scope, budgets, HTTP engine, metrics, SQLite persistence | DOM execution |
| Node Playwright sidecar (on demand) | Master and worker contexts, capture, browser workflows, browser observations | Unbounded scheduling or independent scope expansion |
| Target fixture/site | Respond to authorized traffic | Any access to desktop privileges |

UI → narrowly scoped Tauri commands → authenticated Go HTTP API; Go → browser
worker local API. Go emits WebSocket snapshots/events to the host; the host relays
sanitized events to UI. The UI holds neither sidecar credentials nor arbitrary
shell access. Both workers receive immutable validated run configuration.

Tauri supervises both children without a shell. IPC startup uses inherited pipes
for random per-launch credentials and endpoint discovery, not command-line tokens
or public files. Services bind explicit loopback addresses and ephemeral ports.
Authenticate every HTTP request and WebSocket handshake; validate Host and Origin,
deny web origins, bound payload size and use protocol-version negotiation.
No unauthenticated health endpoint exposing run data; readiness remains on the
private bootstrap channel. These controls require integration tests in Phase 1.

## Repository boundaries (create only when used)

- `apps/desktop`: React/Vite and Rust host, beginning in Phase 1.
- `engines/load`: Go coordinator and HTTP engine; communication shell in Phase 1,
  traffic execution only in Phase 2.
- `engines/browser`: Node/TypeScript Playwright worker, Phase 3.
- `packages/shared`: versioned wire schemas when first exchanged; generated TS/Go
  types or contract fixtures avoid manually divergent interfaces.
- `tests/fixtures`, `tests/integration`, `tests/performance`: introduced with tests.
- `docs`, `scripts`, `.github`: documentation and maintenance artifacts.

Keep domain configuration, run lifecycle and policy separate from networking,
database, clock and platform adapters. Use interfaces at real boundaries, not a
generic plugin framework or microservices platform. No empty internal package.

## Contracts and lifecycle

Proposed protocol v1 has operations: capabilities, validate configuration, start
run, get snapshot, subscribe, stop, and (later) inspect/export. A run contains an
immutable config revision, scope revision, authorization evidence reference,
engine allocation, pacing, deadlines and resource budgets. IDs are opaque;
timestamps are UTC, durations use monotonic clocks, sizes are bytes.

Start takes an idempotency key and rejects ambiguous retries with different config.
Stop is idempotent. Events carry protocol version, run/session IDs, monotonic
sequence, event kind and sanitized payload. Typed errors include stable code,
safe message, retryability and correlation ID. Reject unknown engine capabilities
or incompatible major protocol versions before any target traffic.

Lifecycle: draft → validating → starting → running → stopping → terminal.
Terminal states distinguish completed, canceled, failed and interrupted. Failed
validation does not start a run. Start failure cleans up partial contexts; stop
during start cancels pending allocations. Persist terminal reason. Only the Go
coordinator decides terminal run state after reconciled worker results or an
explicit missing-worker timeout. Never auto-resume a run after restart.

Bound command/event queues. Coalesce live snapshots, retain authoritative counters
and terminal results, and report dropped diagnostic events. A slow UI cannot
block workers or discard terminal outcomes silently. Reconnect obtains a complete
snapshot plus sequence; gaps invalidate incremental state. Heartbeat/lease expiry
stops workers if the host/coordinator disappears. Stop has a priority path outside
telemetry queues; deadline then forced process cleanup is host-owned.

## HTTP engine

Each session owns its cookie jar, navigation state, random seed, pacing clock and
cancellation context. Share a tuned transport only for compatible connection
policies; credentials/cookies remain request/session-local. Never share session
headers or auth state through pooled mutable objects. Isolate transports if future
connection-bound authentication requires it. Use bounded scheduling and at most
one outstanding navigation per HTTP session initially; cap in-flight requests
separately from resident sessions. Waiting sessions do not imply active requests.

Validate URL/scheme/origin/path and resolved addresses before every dispatch,
including redirects. Limit redirects, headers, decompressed bodies, cookie storage,
discovered links and URL lengths. Parse HTML only for accepted content types;
resolve relative links, remove fragments, normalize origins and deduplicate within
bounded per-session state. Honor pacing and session duration. Seeded randomness
makes choices reproducible; it does not make network timing deterministic.

No default retries (they amplify load and alter results). If enabled explicitly,
count each attempt separately. Close bodies; bounded reads may prevent reuse and
must be reported. Track timeout phase and distinguish cancellation from failure.
Scope and resource policy is shared by both engines conceptually and verified with
common contract cases, not assumed equivalent across languages.

## Browser engine

Launch an owned Chromium process with independent nonpersistent contexts. Each
context has separate cookies/storage; contexts are logical isolation, not a
security boundary against malicious native browser exploits. Open the master in
a separate headed Chromium window, never load target content into privileged
Tauri webviews. Master Browser UI controls and inspects this window in the first
browser milestone; embedding is not required.

Capture supported actions using semantic locator candidates, frame identity,
preconditions, value references and explicit completion assertions. Workers run
ordered per-session queues with deadlines and individual acknowledgments. Define
success by observed postcondition, not click dispatch. Report ambiguity, stale
locators, unsupported frames, dialogs, uploads/downloads and timeouts. Default
mirror policy waits for selected workers to settle before advancing; failed
workers are surfaced, not silently resynchronized. Avoid duplicate capture of
click-caused navigations with correlated action/navigation IDs.

Guided workflows are versioned data, not arbitrary scripts. Validate supported
steps, variables, secret references, allowed transitions and destructive-action
classification before starting. Different sessions may choose different approved
workflows. Never record password values; use runtime secret references.

Browser egress is a release-critical open risk: page routing alone may not cover
all browser-originated traffic. Disable service workers in the initial constrained
mode, block unapproved popups/downloads/protocols, enforce request scope and verify
WebSockets, redirects, frames and background traffic against a trap origin.
Do not advertise strict containment until verified; if incomplete, require a
constrained local fixture or an enforced egress boundary. Disclose that blocking
service workers or third-party resources can change website behavior.

## Resources and scheduling

Collect host CPU count, memory/disk availability, process-tree RSS/CPU (including
Chromium descendants), open resources where available and capability probes.
Unknown telemetry is unknown, never zero. Native adapters may use a vetted library;
selection and license checks are Phase 1 work.

Eco/Balanced/Performance select configurable CPU, memory headroom, disk reserve,
in-flight, request-rate and browser-context budgets. Custom changes budgets, not
authorization rules. Use measured startup admission and gradual ramp-up; do not
translate RAM directly into a claimed safe user count. CPU sampling uses deltas
and a documented normalization. Sample about once/second initially; tune by evidence.

On sustained threshold violation, stop new admissions, reduce scheduling rate,
retire sessions at safe boundaries and record requested versus effective load.
Use hysteresis/cooldown to avoid oscillation. Critical memory/disk or lost telemetry
can cancel safely. Never increase beyond user budgets. Threshold values and
default concurrency must be calibrated against Phase 2/5 fixtures before claims.

## Metrics and persistence

The coordinator aggregates bounded histograms and counters in memory. UI receives
coalesced snapshots initially at up to 4 Hz, not one event per request. Separate
HTTP attempts, browser network requests and workflow outcomes; hybrid totals must
not double count the master or confuse actions with requests.

| Measurement | Definition |
| --- | --- |
| Active virtual users | Started, nonterminal sessions; includes pacing waits |
| In-flight requests | Requests dispatched but not terminal; separately reported |
| Completed requests | Full response received; status validation may still fail |
| Failed requests | Transport, timeout, body-limit or configured assertion failure; may overlap completed |
| Canceled requests | Interrupted by stop/deadline policy, counted separately |
| RPS | Terminal attempts per measured elapsed window; success RPS also available |
| Response latency | Dispatch to body completion; queue delay and TTFB separate |
| Percentiles | Mergeable bounded histogram over completed responses, including HTTP error statuses; disclose bounds/precision, overflow and sample count |
| HTTP distribution | Received status per response/redirect hop, not just successful requests |
| Throughput | Observed application bytes/sec; label compressed/decoded semantics; not wire-level TLS overhead |
| CPU/memory | Generator process tree and optionally host; never target server |
| Workflow result | All required steps/postconditions satisfied or explicit failed/canceled result |

Publish terminal-attempt reconciliation and prevent summing overlapping counters.
Report timeouts separately so percentile omission is visible. Show unavailable
browser byte/timing fields as missing. Client saturation and closed-loop pacing
can hide demand; reports must disclose these limits and actual achieved concurrency.

Go is sole SQLite writer. Persist config references, run summaries, bounded time
buckets, workflow definitions and redacted bounded errors; never every raw event
by default. Schema-versioned migrations are transactional with a backup/restore
test before upgrade. WAL/checkpoints and batched writes limit contention; tune
under benchmark. Use local app-data paths, not network shares. On crash mark
unfinished runs interrupted and show the last persisted point/data-loss window.
Disk-full failure stops admission and reports incomplete persistence; never claim
a durable report that was not saved. Export uses atomic destination replacement,
sanitized content and spreadsheet-formula escaping for CSV.

Retention and local backup are explicit user controls. Use SQLite-consistent
backup, not blind copies of a live WAL database. Restore in a temporary directory
and validate schema/counts before replacing data. Secrets live in OS credential
storage or memory-only fallback, never plain SQLite or frontend storage.

## Phase 3 browser implementation

The authenticated Go coordinator owns an on-demand Node/Playwright worker, a
headed master Chromium process and a shared headless worker browser. Target
requests pass through an authenticated Go scope/rate gate; Tauri never embeds
target pages. Contexts retain independent cookies and storage. Action queues and
latest-state progress are bounded. Native Stop revokes network access before
browser cleanup. Resource admission is separate from HTTP sessions. See
[ADR-011](adr/011-master-browser-runtime.md) and the
[Phase 3 guide](PHASE-3-IMPLEMENTATION.md).

## Phase 4 guided workflows

Guided Independent Mode extends the authenticated browser coordinator and shared
action executor with bounded recording, a versioned domain schema, SQLite workflow
storage and independent worker scheduling. Rust supplies native application paths;
the Node storage adapter owns atomic workflow writes and version migration. Every
saved edit invalidates validation; actual one-worker replay writes the outcome.
See [ADR-012](adr/012-guided-workflows.md) and the
[Phase 4 guide](PHASE-4-IMPLEMENTATION.md). Prior phase sections are historical.

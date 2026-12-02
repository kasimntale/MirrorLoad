# Local communication contract

Implemented protocol: version 1. Phase 2 adds authenticated execution commands
and coalesced long-poll progress through the native bridge; see
[PHASE-2-IMPLEMENTATION.md](PHASE-2-IMPLEMENTATION.md). Health now advertises
`loadGeneration: true`. The sections below preserve the Phase 1 bootstrap and
security design. Phase 3 extends the authenticated API with browser commands;
workflow recording APIs remain unavailable.

## Ownership and bootstrap

Tauri starts its bundled `mirrorload-coordinator` without a shell. Go binds an
ephemeral TCP port on **127.0.0.1 only**, generates 32 cryptographically random bytes,
and writes one newline-terminated JSON object to its private stdout pipe:
`protocol` (1), `address` (loopback address/port), `token` (64 hex characters).
This is a secret bootstrap record, never a log. The host bounds it to 4096 bytes
and waits at most 15 seconds. Only Rust retains the token. React never sees it.

Structured JSON logs use stderr and exclude credentials. The host validates
protocol/address/token before connecting. Health requests use a bounded native TCP
client for this single fixed HTTP/1.1 endpoint; it does not follow redirects, use
proxies or accept caller-selected URLs. Connection/read/write deadlines are 2/3/2
seconds; responses are limited to 16 KiB. Go limits headers and read/write times.

## HTTP

`GET /v1/health`, with `Authorization: Bearer <bootstrap token>` and an exact Host
matching the bound loopback address. Every request, including health, is authenticated.
Any Origin header is rejected, even an empty one. No CORS access is granted.

Successful JSON: `protocol: 1`, `status: "ready"`,
`service: "mirrorload-coordinator"`, `loadGeneration: true`.
Errors are JSON with a stable `code`: 401 `unauthorized`, 403 `forbidden_origin`,
405 `method_not_allowed`, 404 `not_found`. Responses are no-store. Unknown routes,
query strings and unsupported methods cannot trigger execution. Execution uses
only the allowlisted authenticated POST routes in the Phase 2 guide.

## React ↔ host commands

| Command | Input | Output |
| --- | --- | --- |
| `load_settings` | None | Validated version-1 settings or actionable error |
| `save_settings` | Strict settings object | Saved settings after atomic file replacement |
| `hardware_info` | None | OS, architecture, logical CPUs, memory bytes, UTC sampling timestamp |
| `coordinator_health` | None | Validated health/capabilities, never credentials or endpoint |
| `test_command` | Allowlisted operation and bounded JSON object | Validated configuration, authorization, run snapshot or results; credentials remain native |

Zod validates incoming native data; Rust serde denies unknown settings fields and
checks budgets. There is no arbitrary filesystem, shell or network command exposed
to React. Only the local main window has capabilities. Browser preview reports
unavailable native services rather than generating synthetic data.

## Lifecycle and standalone use

The coordinator's stdin is a parent-liveness pipe. EOF or interrupt/SIGTERM triggers
graceful shutdown (default five seconds, configurable 1–10 seconds for standalone
use). On native exit, Rust closes the pipe, waits up to six seconds, then terminates
and reaps its owned child if needed. Startup errors also terminate/reap partial
children. A stopped coordinator is reported, never silently replaced mid-session.

The coordinator is independently executable. `--config <file>` optionally accepts
`port` (0–65535; 0 chooses an ephemeral port) and `shutdownSeconds` (1–10). The
config has an 8 KiB limit, rejects null/unknown fields/trailing JSON, and cannot
change the bind address. Keep stdin open while using the service and treat stdout
as secret. Use `npm run coordinator:smoke` for a standalone demonstration that
prints only test results, not the bootstrap record.

Phase 2 execution response framing uses explicit Content-Length, at most 16 KiB
of headers and 256 KiB of JSON. Commands have 2/9/2-second connect/read/write
timeouts and at most 32 KiB of input. The bridge releases its supervisor lock
before waiting for events; it does not poll health on every event request.
Go consumes empty command bodies as well as configuration bodies. Rust reads the
declared frame instead of depending on socket closure after the body.

Run state, authorization and target-rate controls are implemented. WebSocket
transport and adaptive feedback remain future design. Progress uses coalesced
authenticated long-poll snapshots; idle UI has no event-poll loop.

## Phase 3 extension

The native allowlist adds `browser-start`, `browser-status`, `browser-events`,
`browser-command` (navigate/back/forward/reload), and `browser-stop`. Native
`browser_resources` samples the owned process tree identified by the coordinator.
Start receives fresh hardware/profile budgets from Rust. Browser progress uses the
same coalesced authenticated long-poll pattern as HTTP execution.

Go passes a scoped startup document and private gate capability to the on-demand
Node worker over stdin. Commands are bounded newline-delimited JSON; stdout
contains protocol-1 snapshots capped at 256 KiB, not logs. The gate accepts only
authenticated GET forwarding requests and is not an unrestricted browser proxy.
No target or page can access coordinator credentials or the desktop native bridge.

Browser launches from the desktop carry an increasing attempt identifier. Stop
invalidates that attempt even before worker creation and returns a cancellation
acknowledgement when no browser exists yet. A delayed cancelled start is rejected;
a stale Stop cannot terminate a newer attempt. Parent shutdown remains unconditional.

# Independent User Mode

Phase 2 implements network-level virtual sessions. Each user is a Go HTTP client
with independent cookies, navigation state, ID and lifecycle. Users share a safe
connection pool, not cookies. There are no DOM clicks, scrolling, rendering,
JavaScript, browser storage, form submissions or recorded workflows.

## Run a local test

1. Run `npm run desktop:dev`, or build with `npm run desktop:build -- --debug` and
   launch the native debug executable as described in [TESTING.md](TESTING.md).
2. Open **New Test** and select **Use local fixture**. The coordinator starts an
   owned HTTP server on an ephemeral IPv4 loopback port and grants its exact paths.
3. Choose users, duration, rate, navigation and a saved resource profile. Start
   with the defaults: 10 users, 30 seconds per admitted session and 20 requests/sec.
4. Select **Validate configuration** or **Start test**. Follow measurements there,
   in Performance, or inspect Live Sessions. The Stop control stays visible across
   application navigation. Stop cancels pending admissions and in-flight requests
   and acknowledges only after workers finish. Already received server work cannot
   be undone; no new scheduled traffic continues after Stop acknowledges.
5. Closing the application cancels its engine and closes its fixture. The fixture
   can be reused between tests; counters accumulate until application shutdown.

The fixture provides `/`, `/a`, `/b`, `/c`, `/cookie`, `/echo`, `/redirect`, `/slow`
(two seconds), and `/error` (503). Normal discovered links exclude slow/error routes;
enter those exact paths as the starting URL to exercise failures. Cookie/session
diagnostic headers are sent only to the owned fixture. Its ledger retains the first
512 entries and at most 1,000 session counters; total counters continue accurately.
Fixture stats are available through the authenticated `fixture-stats` command.

## Authorize an external target

Enter a public HTTPS URL, expand **Authorize another website**, choose development
or staging, and list exact permitted paths (one per line). Set the intended user
and request-rate limits, then create the challenge. Deploy the displayed JSON
unchanged at `https://your-host/.well-known/mirrorload.json` and select **Verify
authorization document**. Verification is one bounded GET, with no redirects.
The document binds hostname/origin, environment, paths, user/rate limits and expiry.
A checkbox or merely entering a URL never authorizes execution. Deployment requires
control of the target endpoint; use it only with the target owner's permission.

The UI creates 30-minute grants; the service accepts at most one hour. Expiry
cancels running work. Changes beyond the grant require a new challenge. HTTP is
supported for the owned fixture; external HTTP, private networks and production
environments are not enabled. No external concurrent tests were used in development.

## Controls and operational limits

| Control | Effect |
| --- | --- |
| Users | Requested independent sessions; admitted gradually, at most 20/sec |
| Duration | 1-1,800 seconds per admitted session, including pacing and rate waits |
| Think time | Random interval between navigations, 10-60,000 ms; min must not exceed max |
| Timeout | 50-30,000 ms per HTTP hop through response-body completion |
| Maximum rate | Global 1-500 requests/sec, further limited by authorization; no retries or burst accumulation |
| Navigation | Start page only, or choose a permitted anchor from the last eligible HTML response; fallback to start |
| Navigation limit | 1-10,000 navigations per session, at most six HTTP hops per navigation |
| Resource profile | Eco/Balanced/Performance/Custom uses saved Settings budgets and fresh hardware |

Resident admission is the minimum of memory allowance (2 MiB/session) and
`floor(logicalCPUs * cpuBudgetPercent * 32 / 100)`; in-flight capacity is bounded by
`floor(logicalCPUs * cpuBudgetPercent * 4 / 100)`, at least one, and requested users.
Memory allowance respects both the configured fraction of total and available
memory minus the reserve. Unknown memory fails closed. These are policy estimates,
not capacity benchmarks. The owned fixture grant allows at most 100 users/100 RPS.
No universal 1,000-user cap is introduced; the schema has a 100,000-user defensive
bound, with much tighter real hardware, authorization and rate admission. No high
capacity support is claimed. Adaptive runtime feedback remains Phase 5.

Scope is checked before dispatch and each redirect. Only same-origin HTTP(S),
explicit exact paths and GET are allowed. Queries and percent-encoded paths are
rejected; fragments are removed; ordinary relative links resolve against the
response URL. Sensitive endpoint substrings are denied even if listed. Navigation
does not follow forms, script links, CSS, images, iframes or HTML base overrides.
Only `text/html` is tokenized. Discovery is capped at 128 links per response.
Bodies are limited to 256 KiB decoded, response headers to 32 KiB, URLs to 2,048
characters, and cookies to 64 cumulative updates/16 KiB per session. Exceeding a
cookie limit fails the session explicitly. Network failures/HTTP errors terminate
that session; no automatic retries amplify traffic.

## Metrics and sessions

All durations/latencies use Go's monotonic clock. Configured, actually started,
currently active, peak active, completed, failed and cancelled users are separate counts.
Pending users cancelled before admission are not counted as started. Active users
include pacing/rate waits; in-flight requests and peak in-flight are separate.

Each HTTP hop increments total attempts at dispatch. At terminal state,
`total = successful + failed + cancelled`; while running, add in-flight requests.
Success means a fully read response below HTTP 400. HTTP error statuses, transport
failure, timeout and response limits fail attempts. Scope rejection before dispatch
fails the session but does not invent a request. Cancellation at the session deadline
counts an interrupted attempt as cancelled while the session completes its duration.
Status distribution counts received final response headers for each hop; it may
include responses whose bodies later fail. RPS is terminal attempts / run elapsed
time, including ramp and pacing. Server counters can differ during cancellation or
connection failures because dispatch is a client attempt, not proof of receipt.

Average latency covers fully read responses, including HTTP errors, excluding
timeouts/cancellation. p50/p95 use a fixed power-of-two millisecond histogram:
reported values are bucket upper bounds with up to 2x bucket width, not exact
percentiles. The final 131,072 ms bucket is overflow. Sample count is shown.
This is HTTP network latency, not browser page-load or target server telemetry.

Live Sessions shows at most 100 rows per page, latest path and one bounded safe
error message. Additional pages use explicit refresh. Results are memory-only and
are replaced by the next created test; there is no durable history or export yet.

## Communication and verification

All commands use Phase 1 bearer/Host/Origin checks, behind Tauri IPC. The native
bridge allowlists `fixture`, `fixture-stats`, `challenge`, `authorize`, `validate`,
`create`, `start`, `status`, `events`, `stop`, `results`; endpoints are POST under
`/v1/`. JSON is size-limited and configuration rejects unknown fields. Events are
coalesced full snapshots via one outstanding authenticated long-poll, not an
unbounded queue or high-frequency status polling. Credentials stay in Rust.
The inherited parent pipe still cancels execution on host exit or crash.

Run `npm run coordinator:test` for local HTTP tests, `npm test` for form/contract
tests, and the native smoke in [TESTING.md](TESTING.md) for real UI/host/engine
integration. See [ADR-010](adr/010-independent-http-execution.md) for decisions and
[PROGRESS.md](PROGRESS.md) for actual results and remaining qualification limits.

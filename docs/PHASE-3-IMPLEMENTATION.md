# Master Mirror Mode

Phase 3 uses real Playwright browser contexts. One managed Chromium window is the
interactive master; a second, headless Chromium instance holds the worker contexts.
Each Chromium instance also owns renderer/GPU/utility child processes.
These are separate cookie, local-storage, session-storage and page states, not
separate operating-system sandboxes. Independent HTTP User Mode remains separate.

## Run locally

Use Node 24.15.x, repository dependencies (`npm ci`), the installed native toolchain,
and a maintained Microsoft Edge or Google Chrome installation. Playwright Core
1.64.1 is pinned and does not download a browser during dependency installation.
Select the installed channel in the advanced browser settings. The Chromium option
requires a matching Playwright Chromium installation; it is not automatically
installed. Browser installers and bundled Node distribution remain release work.

Run `npm run desktop:build -- --debug`, then open the debug MirrorLoad executable,
or use `npm run desktop:dev`. Select Master Mirror Mode in New Test, or open Master
Browser. Choose **Use browser fixture**, leave one worker initially, and choose
**Start mirroring**. Interact with the managed browser window. The desktop displays
worker outcomes and bounded action records. **Stop mirroring** remains visible
when navigating to another desktop section. Closing the master also stops the run.

The fixture supplies harmless controls explicitly approved for replay. Only fields
marked `data-mirrorload-public` are copied. Passwords and sensitive field names/types
are excluded even when marked public. Workers never inherit master authentication;
account provisioning and secret injection are not implemented. Do not type real
credentials into the public test fields.

## Authorization and network policy

The owned fixture is loopback-only. Other targets require Phase 2's HTTPS ownership
challenge binding exact origin, environment, allowed paths, expiry and load limits.
The maximum context grant includes the master. Every document, asset and fetch path
must be explicitly permitted. No query strings, fragment-bearing navigation, encoded paths, sensitive endpoints,
cross-origin requests, non-HTTP protocols or unapproved private destinations are
accepted. Redirect destinations are validated by Go before returning a redirect.

Each browser request is intercepted and fulfilled through a private authenticated
Go adapter, which uses the existing checked-IP transport and a global paced rate
gate. Cookies belong to the originating context. Browser proxy requests cannot
open CONNECT tunnels or bypass the adapter. Service workers, WebSockets, downloads,
popups, frames and form submissions are disabled. A restrictive additional CSP
intersects with target CSP. TLS verification and Chromium sandboxing stay enabled.
This deliberately restricted browser cannot run every production application.

Button replay is enabled only on the owned fixture, with explicit safe-button
markers and observable result postconditions. External state-changing workflows,
transactions, purchases and automatic form submission are unsupported. Form field
interaction does not imply permission to submit it. Scope and a GET method cannot
make an unsafe application endpoint harmless; authorize read-only paths only.

## Supported execution

Supported: approved links, master URL navigation/Enter, back/forward/reload,
client-side URL navigation, public text fields, checkboxes/radios, single-value
selects, viewport scrolling, and approved fixture buttons with observable results.
Locators prefer test IDs, IDs, accessible labels or roles. Ambiguous or missing
locators fail; there is no coordinate fallback. Iframes, shadow-DOM-specific capture,
multi-selects, drag/drop, file uploads and arbitrary browser gestures are unsupported.

Typing and scrolling are coalesced. Each worker executes actions serially. Barrier
policy waits for worker outcomes before scheduling the next action; independent
policy permits bounded worker lag. The master ingress holds at most 32 actions,
each worker at most 16 queued actions, and results retain the latest 100 summaries.
Slow/failed workers retire; the others may continue. Overflow is explicit, never an
unbounded backlog. Records contain no input values or raw browser error payloads.
Progress is coalesced; a slow subscriber can skip intermediate states but receives
current totals and terminal results. Results are in memory for the current run,
not a workflow recording or report-export feature.

Completion means an actual browser operation and supported postcondition completed.
It does not prove business correctness. Dispatch latency includes coordinator queue
wait; completion latency is maximum worker execution duration for that action.
Both use monotonic clocks. HTTP request counts represent target responses processed
by the Go gate, not successful browser actions. The master contributes network
traffic but never contributes worker-action completion counts.

## Resources and cleanup

Browser admission has its own budget: 512 MiB for browser/master overhead plus
256 MiB per worker, bounded by available memory minus the selected reserve, the
profile's total-memory percentage, logical CPU budget and target authorization.
These are admission estimates, not capacity guarantees. A two-second available-memory
guard stops the run if the reserve is breached. Native telemetry samples the owned
Node/browser process tree, including child processes; memory may double-count shared
pages, and CPU is normalized across logical processors. No high-load tests are run.

Stop invalidates a pending desktop launch attempt before any worker can start.
For an active run it revokes target networking first, cancels requests and queues, closes contexts
and browsers, and closes the Node process. The Go supervisor force-terminates an
unresponsive owned process tree after four seconds. Parent-pipe EOF and authorization
expiry trigger the same cleanup. A completed request cannot be undone by Stop.

## Windows 10 qualification

Playwright's official requirements do not list Windows 10. The local experimental
strategy uses maintained installed Edge with the sandbox enabled, without an old
Playwright release, WSL, Docker, or security-disable flags. This is not official
support restored by choosing a browser channel. See [ADR-011](adr/011-master-browser-runtime.md)
and [progress](PROGRESS.md) for exact execution evidence. Windows 11, macOS (both
architectures) and Linux remain unverified until tested on those systems.

## Verification

Final native acceptance passed on Windows 10 with one master and one worker:
26 fixture requests, 15 completed worker actions, one deliberate timeout, isolated
cookies/storage and verified Stop/process cleanup. An earlier standalone two-worker
run passed with 31 completed actions and an independently verified unaffected peer.
The final native worker count was constrained by available memory. See
[progress](PROGRESS.md) for measured timings, memory, regression results and limitations.

`npm run browser:typecheck` and `npm run browser:test` check browser boundaries.
`npm run coordinator:test -- --verbose` exercises Go admission, authorization,
scope, request pacing and cancellation plus previous HTTP functionality.
After `npm run coordinator:build`, run `npm run browser:integration` for two workers
(or `npm run browser:integration -- 1` when memory permits only one) for real local
browser actions and independent server/browser assertions. On Windows, build the
debug desktop and run `node scripts/native-browser-smoke.mjs` for native acceptance.
The native harness explicitly enables local-fixture automation through a process
environment flag; no product API can activate it, and release hosts remove it.
`npm run browser:lifecycle` verifies rapid action order and injects a slow startup, a real browser crash and both
queue-overflow conditions, one worker at a time. Startup is bounded by a 45-second
coordinator deadline even if the worker becomes unresponsive.
Evidence is generated under ignored `artifacts/`; test helpers never become saved
customer workflows. Run `node scripts/native-smoke.mjs` for Phase 1/2 regression.

Native headed tests require an interactive desktop and permission to launch Edge.
Sandboxed command execution can prevent startup. The local frontend fork-pool
baseline timed out before tests ran; `npm test -- --pool=threads --maxWorkers=1`
passed and is the documented Windows workaround. Run it separately from native
compilation on constrained machines: worker initialization also timed out under
concurrent build activity, while the sequential 18-test run passed.

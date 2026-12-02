# Security and authorization design

Design requirements only; no controls are implemented in Phase 0.

## Authorization and scope

Before each run record explicit user attestation of ownership or permission,
approved origin/path/method scope, expiry and budgets. For non-loopback targets,
require an origin-hosted random challenge (bounded GET at a well-known path with
no redirect) or a documented delegated authorization record reviewed by the user.
The latter is evidence recorded by a human, not automated proof of ownership.
Display the method and its assurance honestly. Challenge traffic is itself bounded
and requires explicit intent. No bulk probes or DNS-range exploration.

Initial test infrastructure is loopback only; external-target verification is a
later Phase 2 capability and must not be bypassed by a checkbox silently labeled
"verified." Store minimal evidence, never sensitive authorization documents in logs.
Expire approval on scope changes and require revalidation before restart.

Canonicalize scheme, host and effective port; permit HTTP/HTTPS only. Default to
exact origin (no wildcard subdomains). Scope includes permitted paths, query rules,
methods, duration, session and request-rate limits. Explicitly approve private/LAN
destinations for development targets; do not grant all private ranges. Block
metadata/link-local/multicast destinations and unapproved loopback aliases. Resolve
and validate all selected IPs at connection time, avoid re-resolution between
validation and dialing, retain TLS hostname checks, and recheck every redirect.
Do not inherit environment proxies that bypass scope policy. IP changes invalidate
the relevant authorization binding until revalidated.

GET can change application state. Approved paths and explicit exclusions are
required even for same-origin exploration; deny known logout/delete/action routes
by default, but do not treat a heuristic denylist as proof of safety. Respect
Retry-After and configured backoff/cancellation on overload responses. No automatic
form submission or destructive workflow classification based solely on label text.

## Threats, controls, gaps and proving tests

| Threat | Planned control | Remaining gap | Proving test |
| --- | --- | --- | --- |
| Website drives localhost control API | Host-mediated IPC, ephemeral authentication, Host/Origin checks | Same-user malware can inspect memory | Hostile web origin cannot start/stop/read runs |
| Redirect/DNS rebinding escapes scope | Validate redirects and dial-time addresses | Browser DNS differs from Go | Resolver fixture and separate trap origin observe zero escapes |
| Target content obtains desktop privilege | Separate Chromium; minimal Tauri capabilities; no remote webview | Browser/native vulnerabilities | Target cannot invoke host commands or access app files |
| Discovery triggers harmful operation | Approved GET paths, bounded discovery, workflow gating | GET safety needs target knowledge | Destructive fixture routes are never auto-followed |
| UI crash leaves workload running | Host supervision, worker leases, deadlines | OS process-tree handling differs | Crash each parent; verify all traffic stops and descendants exit |
| Resource exhaustion | Bounded inputs/queues/bodies, admission and hard stop | Threshold calibration pending | Slow/large/compressed response and queue saturation tests |
| Credentials leak | OS vault or memory-only, secret references, redaction before storage | Some traces can contain page data | Canary secrets absent from logs, DB, errors and exports |
| Browser background traffic bypasses scope | Constrained browser configuration and verified egress policy | Routing alone is not sufficient proof | Workers/WebSockets/service workers/popups/frames trap tests |
| Report injection | Escape HTML and CSV formulas; do not execute imported workflow code | User exports can still be sensitive | Formula, HTML and malformed workflow fixtures |

Emergency stop, scope checks and budgets ship with the first execution engine,
not postponed until the monitoring phase. Rate limits cover redirect hops and
retries as real requests. Browser resource requests also consume traffic budgets;
record impact when throttling changes page behavior. Never disable TLS validation
silently; local test trust setup must be explicit and isolated.

## Data policy

No telemetry upload by default. Persist aggregated measurements and sanitized
diagnostics. Redact Authorization/Cookie/Set-Cookie, password fields, URL userinfo
and sensitive query values before logging or persistence. Strip URL fragments.
Cap error strings and never persist response bodies by default. Capture screenshots,
traces and workflow values only with explicit user selection and retention notice.
Use restrictive per-user app-data permissions. Browser contexts are ephemeral;
close and remove owned temporary profiles after runs. OS credential storage is
preferred; if unavailable use memory-only secrets and explain persistence is unavailable.

Validate imported configuration/workflows against schema and capabilities; never
evaluate JavaScript from imports. Audit artifacts and third-party licenses before
distribution. [SECURITY.md](../SECURITY.md) governs reports; release cannot claim a
working private reporting channel until the actual hosting service is configured.

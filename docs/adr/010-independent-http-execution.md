# ADR-010: Independent HTTP execution and scoped authorization

Date: 2026-10-29. Status: implemented for Phase 2; verification in
[PROGRESS.md](../PROGRESS.md). Supersedes the Phase 1 no-traffic capability only.

## Context and decision

The existing Tauri host, React UI, native settings/hardware and authenticated Go
coordinator remain the architecture. The runner package owns immutable scope,
configuration, admission, sessions and aggregation. The coordinator adapts commands;
React never receives coordinator credentials or sends target requests.

Every session has its own bounded cookie jar, random navigation stream, opaque ID,
current path, deadline and terminal state. A run shares one HTTP transport and
bounded request gate, with one global paced token source including redirect hops.
Admission ramps at one user per 50 ms. No process per user, retries, browser engine,
workflow recording, raw request-history database or UI-generated measurements.

The HTML tokenizer is `golang.org/x/net/html` from pinned x/net v0.62.0 (BSD-3-Clause).
It handles real HTML comments, scripts, attributes and relative anchors without
pretending a regex is an HTML parser. Only text/html anchor hrefs are eligible.

## Authorization and containment

The coordinator can create one owned loopback fixture. No arbitrary loopback URL
receives that exception. Other targets require an exact, short-lived JSON challenge
at their public HTTPS origin's well-known path. It binds origin, development/staging
environment, exact paths, maximum users/rate and expiry. This demonstrates control
of that endpoint and an explicit scope declaration, not a legal ownership audit.
Production environments are intentionally unavailable in this milestone.

Every request and redirect checks the same scope. The transport resolves at dial
time, rejects private/special addresses and dials the validated IP directly, retaining
TLS hostname verification. Proxies are disabled. Reused connections retain their
already checked destination; new connections repeat validation. Queries, encoded
paths, sensitive route names and cross-origin navigation are denied. Explicit path
approval is still necessary because GET alone does not establish harmlessness.

## Progress delivery

Use authenticated, single-flight long-poll snapshots through narrowly allowlisted
native commands, instead of adding WebSocket framing/library dependencies now.
This is a documented deviation from the proposed WebSocket transport, not a change
to authentication or process ownership. The server waits for change, coalesces at
250 ms, and sends a full snapshot at least on a one-second timeout. There is no
per-request event queue. React starts its next wait only after decoding the prior
snapshot. Stop uses a separate request and never waits behind the progress request.
One page of 100 sessions is included; additional pages are fetched explicitly.
Native response framing uses bounded headers and exact Content-Length rather than
waiting for EOF; all POST commands consume their bounded request body. This was
added after intermittent native response-read failures during Windows acceptance
tests. Lost Start replies are reconciled against authoritative status, and Stop
can cancel preparation before dispatching Start.

## Resource and result boundaries

The Rust bridge supplies fresh measured hardware and the selected saved profile's
budgets. Admission uses available-memory reserve, a 2 MiB per-session allowance and
CPU-derived resident/in-flight limits. These are conservative policy estimates,
not measured machine capacity. Custom changes budgets, not scope rules. Full
adaptive CPU/memory control and high-load qualification remain Phase 5.

Keep only the current run's bounded results in memory. A new run replaces them;
restart loses them. Durable history/export remains Phase 6. Histogram percentiles
are explicitly upper bucket bounds, not fabricated precise percentiles. Network
attempts, response statuses, cancellation, started users and active users remain
distinct. The fixture's bounded ledger supplies independent traffic evidence.

## Consequences

This delivers a useful, contained HTTP mode without requiring Playwright. Some
websites cannot be tested because queries, private targets, production environments,
large bodies, login and JavaScript behavior are excluded. Authorization must be
renewed after expiry. Packaging, native platforms other than the development host,
and external-target end-to-end verification remain separately qualified work.

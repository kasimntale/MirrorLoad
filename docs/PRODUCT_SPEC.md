# MirrorLoad product specification

Version 1.0, recorded 2026-10-27 from the user-authorized master specification.
This document preserves the product requirements in an implementation-oriented
form. Phase allocation is in [ROADMAP.md](ROADMAP.md); Phase 2 is now authorized.

## Identity and mission

MirrorLoad is an Apache-2.0, community-driven, local desktop application for
authorized website interaction, browser orchestration and performance testing.
It must be maintainable and suitable for public development, not a disposable
prototype. Core use requires no subscription, external API, cloud, remote database,
Docker, WSL, or Windows-only service.

The primary journey is open → authorized URL → mode → users → start → observe
actual activity → monitor → stop → review → export. Every interaction, request,
response, metric and completion claim must be backed by actual execution.

## Operating modes

### Independent User Mode — primary feature

Independent logical sessions maintain separate cookies and state. Support visits,
redirects, HTTP navigation, request/response processing, timeouts and failures,
configurable intervals and session duration. Patterns include homepage-only,
discovered approved pages, randomized permitted links, weighted navigation and
explicit workflows. Users need not repeat identical choices.

Initial automatic exploration is safe same-origin GET only. Scope is enforced on
every request and redirect. Discovered links are not inherently safe: path approval
and exclusions are required. Forms, arbitrary buttons and JavaScript behavior are
not HTTP-engine capabilities. State-changing requests require explicit authorized
workflows, never automatic exploration.

### Master Mirror Mode

A real master Chromium browser captures navigation, links, buttons, scrolling,
text entry, forms, dropdowns, checkboxes and client-side navigation. Supported
actions are reproduced in selected independent contexts using stable semantic
identifiers (roles, labels, attributes), not coordinates alone. Track completion
and failure per worker. Broadcasting or attempting an action is not success.

### Guided Independent Mode

Record supported navigation and interactions, validate, edit, save and execute
reusable workflows. Support variable test data, pacing, independent state,
multiple approved workflows and success/failure outcomes. Unsupported actions
must be surfaced. Never infer or automatically execute destructive operations.

## Engines and scale

Go provides concurrent HTTP sessions with separate cookie jars, timeouts,
redirect checks, connection reuse, scheduling, pacing, cancellation, validation,
errors and measured network metrics. No process per HTTP user; queues and
resources are bounded. Playwright/Chromium provides JavaScript, DOM, cookies,
local/session storage, routing, browser events, console errors and network events.
Real contexts consume appreciably more resources and require separate budgets.

Hybrid architecture permits both engines in one run. UI and reports distinguish
configured users, actual sessions, and real contexts. Private beta target is
500–1,000 lightweight users; long-term target is 2,000+. These are benchmark-gated,
not supported-capacity claims. Measure at 10, 50, 100, 250, 500 and 1,000 users.

## Resources and platforms

Detect OS, architecture, logical CPUs, total/available memory, application memory,
disk capacity and engine capabilities. Eco, Balanced (default), Performance and
Custom profiles combine measurements and configurable budgets; RAM-per-user
estimates alone must not govern scheduling. Monitor during runs and reduce load
gracefully under pressure. Keep idle use and unnecessary disk I/O low, UI responsive,
and cancellation reliable. No hard global cap based on one laptop.

Targets: Windows 10/11 x64, macOS ARM64, macOS x64 while dependencies support it,
Linux x64; future Linux ARM64. Isolate platform-specific lifecycle, storage and
telemetry. Build success alone never establishes runtime support.

## Technology and UX

Preferred stack: Tauri, React, TypeScript, Vite, Tailwind CSS, Playwright/Chromium,
Go, local HTTP/WebSocket, SQLite, in-memory aggregation with bounded persistence,
and Recharts or a lightweight alternative. Use Go tests, TypeScript tests,
Playwright integration tests and GitHub Actions. Evaluate compatibility, packaging,
runtime footprint and maintenance before adoption; record decisions.

Navigation: Dashboard, New Test, Master Browser, Live Sessions, Performance,
Reports, Settings. Keep advanced configuration progressive. Provide accessible
controls, keyboard navigation, consistent spacing, clear errors, loading and empty
states. Use restrained colors, no decorative gradients, purple AI theme, excessive
animation, marketing filler, fake metrics or apparently functional placeholder controls.
Unavailable capabilities must be clearly explained.

## Metrics

Collect configured users, actual active users, real contexts, lightweight sessions,
completed and failed requests, requests/sec, response-time percentiles, status
distribution, throughput, duration, client CPU/memory, successful and failed
workflows. Publish definitions, denominators and missing-data states. Client
measurements never imply server CPU, RAM or database observability without an
explicit authorized server integration. No fabricated results or benchmarks.

## Safety and security

Verify ownership or authorization; require explicit scope. Default same origin,
concurrency/rate limits, conservative resource budgets, emergency stop, automatic
cancellation thresholds, credential protection and sensitive-data redaction.
Prevent accidental cross-origin requests. Do not implement CAPTCHA bypass,
anti-bot evasion, stealth, evasion-oriented proxy rotation, unauthorized traffic or
automatic destructive actions. Initial load tests use controlled local fixtures.

## Engineering and public development

Strong types, clear interfaces, modular architecture, structured logs, explicit
errors, automated checks, reproducible dependency management and version control
are required. Avoid premature optimization, duplication, excessive dependencies,
unreviewable rewrites and unverified claims. Preserve working functionality.

Maintain Apache-2.0 LICENSE, README, contributor/conduct/security policies, issue
and PR templates, setup, architecture, test and release docs. Do not commit secrets,
personal credentials or machine-specific configuration. Create monorepo packages
when needed, not empty structures to match a diagram.

## Phase governance and continuity

Phases 0–7 are individually authorized. At phase start read AGENTS, this spec,
architecture and progress, inspect implementation and confirm scope. At close run
checks, fix in-scope failures, update progress/decisions, report functionality,
actual tests, gaps, limitations and verification instructions, then stop for approval.
Progress records current/completed phases, active/completed/pending tasks, bugs,
blockers, results and next actions for a new session. Use the completion-report
fields specified in AGENTS. Never automatically begin another phase.

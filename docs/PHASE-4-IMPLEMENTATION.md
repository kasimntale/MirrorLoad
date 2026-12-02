# Phase 4: Guided Independent Mode

## Record and save

Choose Guided Independent Mode in New Test or Master Browser. Authorize the target
with the existing ownership challenge, or use the owned browser fixture. Configure
one worker initially and open the managed recorder. Start Recording, demonstrate
public interactions in its browser window, then Stop Recording. Pause/Resume and
Discard are available. Recording does not mirror actions to workers. A recording
indicator and captured steps appear in the desktop.

Supported steps: initial/direct navigation, links, approved fixture buttons, public
text input, checkbox/radio, dropdown, relative scroll and client navigation.
Typing/scroll capture is coalesced. Click-caused navigation is not a second step.
Element visibility waits can be added in the editor; ordinary action readiness
and action timeouts are also enforced.

Fields must carry data-mirrorload-public and pass sensitive metadata checks.
Password/authentication/payment/contact fields are excluded, not persisted as
plaintext. Arbitrary form submission, credentials, uploads, destructive buttons,
frames, WebSockets and service workers remain unsupported. External fixture-safe
button markers do not authorize external button execution. Never enter sensitive
values in public test fields or the editor.

Save Workflow stops the managed browser before committing the edited document.
The library survives restart. Edit names/descriptions, public values, locators and
timeouts; remove steps, move compatible same-page steps upward, and add readiness
waits. The first navigation cannot be removed. Saves require revalidation. Duplicate
creates a new unvalidated ID. Delete requires confirmation. Unsaved editor changes
block switching workflows; save or explicitly discard them first.

## Validate

Select Edit, then Validate workflow. Validation executes the saved revision in one
fresh Chromium context. Success comes from real navigation/DOM postconditions;
timeouts and failed steps are stored with actionable messages. Selectors are never
silently repaired. Recording is not validation. Current authorization is required
again after restart. The fixture uses an ephemeral origin; explicitly rebind a
reopened fixture workflow with Use currently authorized origin, save and validate.
Do not rebind unrelated targets without reviewing paths and actions.

## Independent execution

Select one or several validated workflows. Choose single, equal or weighted
assignment; weights must be positive integers. Configure workers and native
resource profile in the browser configuration. Each worker owns its cookies,
localStorage, sessionStorage, page and progress. Workers share a Chromium process
rather than launching one process per user. Recorded actions execute asynchronously
with seeded independent delays. The master can remain idle throughout playback.

Session duration is 90–1800 seconds. Finishing early leaves a worker idle until its
session ends; no activity is invented. Enable repetition explicitly to repeat,
with optional idle time between journeys. Each action has a bounded timeout; a
session deadline interrupts unfinished work and reports failure. Emergency Stop
revokes networking, cancels pacing, closes contexts and reaps managed processes.
Worker progress distinguishes executed actions, failures, completed/failed journeys
and elapsed time. These are in-memory current-run observations, not durable reports.

## Public test variables

The editor accepts JSON definitions, for example:

```json
[{"name":"keyword","values":["notebook","pencil"]}]
```

Apply definitions, then select a variable on an input/select step. One value is
shared, or values are indexed by worker assignment order. Missing values fail
before execution. Use approved non-sensitive test values only. Credential variables
are deliberately unsupported. Material changes always require revalidation.

## Storage and architecture

The native application data directory contains workflows/workflows.sqlite, including
versioned definitions and last validation. No browser profiles or cookies are
stored. Atomic SQLite writes and revision checks reject stale edits; malformed
records are excluded with a visible warning, preserving valid records. For recovery,
close the app and back up the database and any WAL/SHM files before repair; no
silent reset occurs. Future database versions are rejected.

See [ADR-012](adr/012-guided-workflows.md) for bounds and process boundaries.
The browser gate still enforces approved exact paths, GET-only traffic, expiry and
rate limits. Resource admission is independent of HTTP user capacity. Windows 10
continues using pinned Playwright Core and installed Edge; other targets remain
unverified unless explicitly recorded in progress.

## Reproduce verification

Run the standard commands in [TESTING.md](TESTING.md), plus `npm run workflow:test`.
`node scripts/guided-integration.mjs` exercises actual local recording, persistence,
validation, independent assignment, DOM/storage evidence, cancellation and an
intentional missing-selector failure. It selects two workers only with measured
memory headroom. Generated evidence stays under ignored artifacts/guided.

Build the desktop debug application, then run `node scripts/native-guided-smoke.mjs`.
It drives actual desktop controls, saves/restarts/reopens workflows, validates,
executes and stops workers. Browser actions are performed by an explicit local-only
acceptance hook and asserted against DOM/storage/server evidence. See
[PROGRESS.md](PROGRESS.md) for actual commands, results and remaining coverage.
Only local fixtures are used; no production traffic, large context loads, VPN/proxy
routing, optimization milestone or durable reporting is included.

## Verification limits

Native and browser evidence covers the owned fixture on Windows 10, not deployed
external sites or other operating systems. Scheduler isolation and validation
cancellation also have unit tests with explicit page doubles; these are distinct
from real-browser evidence. No disk-full injection, OS crash/power-loss durability
qualification, or screen-reader certification is claimed. Public form values are
opt-in test data; plaintext credential handling is intentionally unsupported.

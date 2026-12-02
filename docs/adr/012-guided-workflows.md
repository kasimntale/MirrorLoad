# ADR-012: Persisted guided workflows on the managed browser engine

Date: 2026-11-01. Status: implemented; verification recorded in progress.

## Context and decision

Phase 4 needs reusable browser journeys without requiring handwritten scripts.
Preserve the Go coordinator, authorization/request gate, native resource admission,
and Phase 3 Chromium contexts. A guided runtime consumes versioned workflow data
through the same action executor; it does not broadcast live master actions.
Recording diverts captured actions into a bounded draft without replaying them.
Validation runs one fresh worker and stores its observed outcome. Independent
execution assigns a saved validated revision to each worker, with separate clocks,
seeded pacing, storage, navigation and outcomes. Playback never needs master input.

Persist workflows in an application-data SQLite database. Node 24's built-in
DatabaseSync avoids another native dependency and shares the existing Node runtime.
See [Node 24 SQLite documentation](https://nodejs.org/download/release/latest-v24.x/docs/api/sqlite.html).
A short-lived storage adapter handles authenticated coordinator CRUD commands;
the browser runtime writes validation outcomes directly through the same adapter.
Rust supplies the application data directory, overriding caller paths. Workflows
contain origins and relative URL paths, never native filesystem paths.

## Integrity and bounds

Schema version 1 and database user_version 1 are independent. Empty databases
migrate in a transaction; unknown versions fail closed. Prepared statements,
FULL synchronization, WAL, atomic writes and optimistic revision checks protect
updates. All saves invalidate validation. Validation writes compare the exact
saved document so an intervening edit cannot acquire a stale success result.
Only actual replay can write a validated result; CRUD strips supplied validation.
Malformed records are reported separately without replacing the database.

Bound workflows to 100 steps/24 KB, the library to 100 records/200 KB, assignments
to 16 workflows, and telemetry to current worker counters. SQLite is workflow
persistence, not Phase 6 durable test reporting. Request rate and authorization
expiry remain authoritative in Go; normal browser sessions are 90–1800 seconds.

## Safety and consequences

Edited workflows require independent replay checks for approved public fields,
fixture-safe buttons, scope, exact locators and postconditions. No arbitrary code,
credentials, session copying, uploads, submissions or irreversible operations are
supported. External buttons remain disabled; supported external public fields
must opt in with data-mirrorload-public. Recorded data is not proof of permission.

The shared worker browser retains isolated contexts. The managed master remains
open during playback but is not a scheduler or source of playback events. This
reuses lifecycle code at some startup/memory cost. Installer bundling and broad
platform qualification remain later work, not a claim of this local debug build.

# Changelog

## Unreleased

- Prepared the local [0.1.0-beta draft](docs/RELEASE-NOTES-0.1.0-beta.md) for the
  verified Windows installer. Its installed version remains `0.1.0`.

- Phase 0 product requirements, architecture, decisions, safety design, environment
  and skills assessment, phase gates, test/benchmark strategies and contributor docs.
- Dependency-free local documentation validation.

### Added

- Phase 4 Guided Independent Mode: bounded browser recording, workflow editor,
  SQLite persistence, real validation, independent assignment, pacing and public
  variables. Native fixture acceptance and earlier-mode regressions are recorded
  in docs/PROGRESS.md.
- Replay-time public-field/button checks, ordered capture validation and storage
  operations that do not hold the Emergency Stop lock.

- Phase 1 React/Tauri navigation, local settings, resource profiles and native hardware snapshots.
- Go coordinator with authenticated loopback health, bounded configuration and graceful shutdown.
- Frontend, Go and Rust tests, Windows native smoke harness and cross-platform build CI.
- Pinned dependency lockfiles and development scripts. Runtime validation is tracked in docs/PROGRESS.md.

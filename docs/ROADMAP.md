# Phased roadmap and acceptance gates

Phase 5 is provisionally accepted; Phase 6 monitoring/reporting is authorized.
Phases 1-4 are provisionally accepted. Each phase requires explicit approval before work
starts, the prerequisite document review, actual checks and a completion report.
Later-phase criteria below are planned, not completed. Safety controls accompany
the first traffic feature even though Phase 6 consolidates the safety UI.

| Phase | Deliverables | Acceptance evidence |
| --- | --- | --- |
| 0 Foundation and architecture | Environment/skills assessment, product/architecture/decisions, test and benchmark strategies, public-project docs | Required docs exist; local references and formatting/config checks pass; risks and blockers recorded; no app/engine scaffolding |
| 1 Application foundation | Native Tauri shell, React navigation, configuration, hardware detection, authenticated local communication shell | Launch/close on development host; config survives restart and rejects malformed input; unknown telemetry displayed honestly; handshake/auth/version/stop/disconnect tests; no orphan child; keyboard navigation; platform test matrix records untested targets |
| 2 Independent User | Go sessions, cookies, approved GET discovery, pacing, cancellation, basic live metrics | Local fixture sees real requests and isolated cookies; redirect/scope/rate/timeout/body-limit cases pass; counters reconcile; emergency stop halts admissions immediately and quiesces within deadline; seed reproducibility; no automatic writes |
| 3 Master Mirror | Owned master Chromium, action capture, independent contexts, ordered broadcast, per-worker outcomes | Supported interaction matrix passes against fixture; ambiguous/unsupported/failed actions reported; storage isolation; hostile-origin trap remains untouched; browser disconnect/stop cleanup; Windows 10 decision resolved before support claim |
| 4 Guided Independent | Record/edit/validate/replay workflows, pacing and variables, multiple journeys | Recorded workflow replays against real fixture state; variable isolation; schema/locator/action validation; failure reporting; no password recording or automatic destructive operations |
| 5 Performance | Profiling, adaptive control, controlled concurrency benchmarks | All six tiers attempted with reasons for early stops; measured actual concurrency and target counters; repeated resource profiles; no claim of 500–1,000 capacity without sustained evidence; CPU/memory/goroutine/handle leaks investigated |
| 6 Monitoring/reporting | Live charts, inspector, durable history, exports, consolidated safety controls | UI stays responsive during runs; persisted totals match final counters; migrations/restore/disk-full tested; interrupted runs honest; CSV/JSON export verified and redacted; unavailable metrics never zero-filled |
| 7 Private beta | Integration hardening, CI, native packaging, docs, fixes | Windows package and native macOS/Linux validation; per-mode support matrix; clean-machine install/offline execution/stop/uninstall; license inventory/SBOM/checksums; security reporting channel verified; release checklist complete |

Phase 1 communication means readiness/capability/control plumbing, not a load
engine. Use marked test doubles for protocol tests; never display synthetic metrics
as live results. Phase 2 must expose enough real status and stop control to test
safely; Phase 6 adds the complete monitoring product.

## Risk gates and ownership

| Risk | Owner role | Resolve by |
| --- | --- | --- |
| Windows 10 versus current Playwright | Maintainer/platform engineer | Before Phase 3 platform commitment |
| Missing Go/Rust and unverified native prerequisites | Phase 1 implementer | Before native build |
| Browser runtime distribution and offline use | Desktop/browser engineer | Prototype packaging in Phase 3, qualify in Phase 7 |
| Browser traffic outside routing hooks | Security/browser engineer | Before non-fixture browser tests |
| Coordinator overload or lost telemetry | Go/performance engineer | Fault tests in Phase 2, measured tuning in Phase 5 |
| SQLite driver/build cost | Go/desktop engineer | Before persistence implementation |
| Target authorization and harmful GET routes | Security/engine engineer | Before Phase 2 traffic |
| No public remote or private reporting channel | Repository maintainer | Before public collaboration/release |

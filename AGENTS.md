# MirrorLoad engineering instructions

## Phase authorization

Phase 7A is accepted for the local Windows 10 debug scope.
Phase 7B is accepted for experimental Windows 10 x64 packaging and focused installed verification.
Phase 7C is authorized: cross-platform compatibility and verification.
Do not begin milestones 7D-7E without explicit authorization.
Phase 6 is provisionally accepted. Record evidence before advancing milestones.
Publication, external distribution, commits, tags, remotes, pushes and Git identity
changes remain unauthorized. Do not implement geographic VPN/proxy routing,
remote workers, cloud infrastructure or AI exploration.
The user approved official stable Go, Rust/Cargo MSVC, and Microsoft C++ Build Tools
with Windows SDK installation. These are installed; Phase 1 is complete on the
available Windows 10 debug toolchain. Stop after Phase 7 and await explicit approval.
See docs/PROGRESS.md for evidence and limitations.
Do not install unrelated system dependencies or skills.
User instructions take priority.

At the start of every phase read this file, [product specification](docs/PRODUCT_SPEC.md),
[architecture](docs/ARCHITECTURE.md), and [progress](docs/PROGRESS.md), then inspect
the actual implementation and confirm the authorized scope. Discover installed
skills and read relevant instructions; do not assume a listed skill is installed.
The [skill assessment](docs/SKILLS.md) records this session's discovery.

## Engineering rules

- Preserve working code and user changes. Explain significant changes in an ADR.
- Keep domain rules independent of UI, storage, and transport implementations.
- Use strict types and runtime validation at process and network boundaries.
- Never fabricate traffic, metrics, interactions, tests, or platform validation.
- Lightweight sessions are HTTP clients, not rendered browser users.
- All traffic requires authorization, explicit scope, bounded concurrency and rate.
- Default exploration is same-origin GET on approved paths; never infer permission
  to submit forms or execute destructive operations from discovered content.
- No CAPTCHA bypass, stealth, evasion, or proxy rotation for evasion.
- Use local fixtures for initial tests. No production load tests by default.
- No credentials, browser profiles, raw sensitive payloads, or personal paths in Git.
- Use native platform paths and lifecycle adapters; no required Docker or WSL.
- Pin dependencies and commit ecosystem lockfiles when dependencies are introduced.
- Add packages only when an implemented feature needs them; avoid empty scaffolds.
- Test failure paths and cancellation, not only successful requests.
- Skills are guidance, not runtime dependencies. Keep this repository usable without them.
- This milestone is a local working-tree delivery. Do not create a remote, publish,
  push, or alter Git identity/settings as part of Phase 0.

## Phase closeout

Run relevant checks, fix failures in scope, update decisions and progress, record
actual results and limitations, give verification instructions, and report PHASE,
STATUS, IMPLEMENTED, TESTS, ARCHITECTURE, RESOURCE IMPACT, ISSUES, NEXT PHASE,
and APPROVAL. Stop and wait for explicit authorization; completion is not approval
for the next phase.

Verification: `npm run check:docs`, `npm run typecheck`, `npm test`, `npm run build`,
`npm run coordinator:test`, `npm run coordinator:build`, `npm run coordinator:smoke`,
then Cargo tests and desktop build. See docs/TESTING.md for native commands.

# Release-readiness checklist

## Phase 7E local tester preparation

- [x] Prepare the [Windows beta guide](WINDOWS-BETA.md), [known issues](KNOWN-ISSUES.md) and [draft notes](RELEASE-NOTES-0.1.0-beta.md).
- [x] Record the exact [installer checksum and inventory](RELEASING.md) using the accepted Windows baseline.
- [x] Recheck installed files, notice inputs and package hygiene. Retain the local audit without including personal runtime data.
- [x] Verify installed first-run keyboard navigation and Independent Stop, browser prerequisite guidance, report history and native JSON export.
- [x] Verify keyboard activation of Guided Emergency Stop in a running installed recorder.
- [ ] Complete the remaining manual accessibility checks recorded in the beta evidence.
- [ ] Verify an organizer-provided private contact and obtain separate approval before inviting testers or transferring artifacts.

## Phase 7D experimental Windows 10 gates

Phase 7D is authorized for local qualification. See [Phase 7D evidence](PHASE-7D-IMPLEMENTATION.md).

- [x] Exercise single-close behavior, rejected close and bounded forced outcome classification in focused verification.
- [x] Correct the installed supervisor path boundary and lock the patched `url` release.
- [x] Confirm normal Independent, Mirror and Guided Stop on the installed candidate.
- [x] Confirm bounded forced cleanup, sibling survival, faults and restart recovery in installed verification.
- [x] Confirm installed artifact, runtime, scope, export and notice checks in their documented scope.
- [x] Record bounded installed startup/shutdown, keyboard and performance observations.
- [x] Remove the Windows startup dependency and verify ten fresh/reused-profile launches within the documented observation window.
- [x] Run one final strict three-mode regression on the audited startup-corrected installer.
- [ ] Complete the remaining manual accessibility checks listed in the 7D evidence.

## Phase 7C gates

7B is accepted for experimental Windows 10 packaging. 7C source preparation
was reviewed. Phase 7E and distribution require separate authorization.
Current platform evidence is in [Phase 7C](PHASE-7C-IMPLEMENTATION.md).

- [x] Add native target recipes, pinned Node archives, suffix/resource handling and reduced-PATH worker verification.
- [x] Share absolute browser detection with launch and label unavailable channels truthfully.
- [x] Preserve Windows Job Object architecture and Chromium sandboxing.
- [x] Remove unconditional Unix cleanup success; reject production browser launches before uncontained spawn.
- [ ] Implement and natively qualify Unix detached-browser ownership and crash cleanup.
- [x] Complete Windows 10 optimized package and scoped installed regression; final discovery resource fix checked separately. Normal browser Stop used forced fallback, not graceful completion.
- [ ] Natively build/package/install/test Windows 11 independently.
- [ ] Natively build/package/install/test macOS ARM64 and x64 independently.
- [ ] Natively build/package/install/test Ubuntu 24.04 x64, including WebKitGTK, permissions and native export dialogs.
- [ ] Execute the prepared CI on authorized runners; YAML alone is not evidence.
- [ ] Review actual native-target notices, signing, notarization and OS sandbox prerequisites.

Do not call 7C complete while these native/source gates are open. No dev toolchain
or silently downloaded browser may become an installed-application dependency.

All unchecked gates require evidence from the actual candidate. A design or debug
test does not satisfy an installed-release gate. Publication is separately authorized.

November 20 correction evidence is recorded in [the audit](PHASE-7-RELEASE-AUDIT.md).
Windows containment and bounded failure reporting have passing debug evidence.
The approved Go security update and rebuild checks passed. The reporting correction
preserves first errors, drains late acknowledgments and delays terminal persistence
until owned cleanup. Focused regressions and final rebuilt three-mode acceptance
pass. Phase 7A is complete within the local Windows debug scope. Phase 7B was
subsequently authorized and its local packaging/focused acceptance is complete.
See [progress](PROGRESS.md) for retained failures and the current disposition.
No installed-candidate gate below is promoted by debug passes.

## Phase 7B local closeout

The [packaging record](PHASE-7B-IMPLEMENTATION.md) contains the optimized build,
unsigned installer hash, final installed inventory, reduced-PATH UI/process audit,
three-mode runtime acceptance, forced cleanup and unrelated-sibling checks,
exports/recovery, and reinstall/uninstall data-preservation evidence. Original
profiles are restored. Earlier failures and the narrow Windows 10 experimental
scope remain explicit. Phase 7C-7E and distribution are not authorized. The broad
candidate checklist below is not implied complete by these focused checks.

## Phase 7A local closeout

- [x] Preserve Job containment and truthful failed-graceful/forced cleanup outcomes.
- [x] Retain prior 14/14 lifecycle and 13/13 native fault evidence.
- [x] Focused ownership, unrelated-sibling and blocked-write regressions pass.
- [x] Targeted slow-close/lost-ack reach browser readiness and verify descendant exit.
- [x] Final Independent, Mirror and Guided debug regressions pass; retain failed attempts and corrected harness cleanup evidence.
- [x] Resolve six current-input notice gaps and document MPL source requirements in [the inventory](THIRD-PARTY-NOTICES.md).
- [x] Download official Go 1.27.4 MSI; verify official SHA-256, exact size and valid Google LLC signature without installing.
- [x] Explicitly approve and install official Go 1.27.4; verify all three rebuilt coordinator versions, Go tests/vet, build, smoke and targeted shutdown checks.
- [x] Resolve the retained post-update Mirror reporting-pipe failure; preserve the first adapter error and verify durable terminal reports through forced cleanup.
- [x] Verify adapter-loss recovery as interrupted with unchanged SQLite metrics/samples and no invented end time.
- [x] Verify first-error precedence, late-reply framing, nonblocking Stop, terminal persistence and JSON/CSV/HTML exports in focused regressions.
- [x] Mark 7A complete only after remaining reliability failures are resolved; stop for separate 7B approval.

## First Windows candidate

November 18 correction evidence: lifetime Jobs and per-run active-member queries
are implemented; Go ownership regressions, Rust tests and strict Clippy passed.
Standalone empty-Edge closure still exceeded the four-second deadline. Native
fault matrix passed 13/13 and all three native mode regressions passed on Windows 10.
The final lifecycle matrix passed 14 runs plus a sampled startup-failure rerun;
explicit forced outcomes remain distinct from graceful completion.
Go 1.27.4 is installed and embedded in all rebuilt coordinator copies; the
post-update advisory refresh no longer matches GO-2026-6859.
The fresh advisory inventory also flags chrono as unmaintained (informational).
The 255-entry local notice inventory now has six verified supplements and no
missing top-level notices. Actual candidate inclusion remains a packaging gate.
These findings do not qualify an installed candidate or authorize Phase 7B.

- [x] Optimized host/coordinator and matching Node/worker closure packaged; no global development tools or repository paths required (local Windows 7B evidence).
- [x] Absolute trusted runtime paths, clean inherited environment, no acceptance hooks or debug ports (local Windows 7B evidence).
- [ ] Install and launch outside repository with developer PATH removed; per-user privileges and correct identity/icons.
- [ ] Browser discovery, missing-browser diagnostic, maintained version and sandbox-enabled launch verified.
- [ ] Fresh/reused/history/workflow/interrupted profiles start repeatedly; all attempts retained; unresolved failures assessed.
- [ ] Coordinator/worker early exit, unavailable/locked storage and low-memory admission fail explicitly without traffic.
- [ ] Shutdown during initialization and active work; independently observed child identities exit within bounded deadline.
- [ ] HTTP isolation, scope, redirects, rate control, accurate fixture counters, resource feedback and Stop pass.
- [ ] Mirror capture/replay, isolated contexts, success/failure, scope and cleanup pass.
- [ ] Guided recording/editing/validation/persistence/variables/pacing/playback/failure and cleanup pass.
- [ ] Reports survive restart; migrations, interrupted recovery, retention/delete, backup/restore and storage-full tests pass.
- [ ] Native JSON/CSV/HTML export and failed/cancelled export pass with exact fixture totals and redaction.
- [ ] Authentication, target authorization, denied outbound traffic, credential canaries and emergency Stop pass.
- [ ] npm, Rust and Go advisory reviews and complete redistributed license/notice inventory resolved.
- [ ] Install/update/reinstall/uninstall preserve intended user data; manual backup/update documented.
- [ ] Accessibility and usability qualification complete; remaining gaps disclosed.
- [ ] Signed/unsigned status, hashes, sizes, prerequisites and actual platform evidence recorded.
- [ ] Ten or more candidate startup cycles and conservative release performance measurements recorded separately from debug.
- [ ] No unexplained release-blocking failures; security contact and tester instructions ready.
- [ ] Separate publication/distribution approval obtained before any sharing.

## Additional platform qualification

Windows 10 results never qualify Windows 11. Windows 10 browser operation must
remain experimental even if local tests pass. For each macOS architecture require
native build/install/run, resource paths, SQLite/export/dialog, browser discovery,
sandbox and cleanup evidence; signing/notarization or unsigned limitations recorded
without bypassing Gatekeeper. Linux x64 additionally requires a named distribution,
WebKitGTK/Zenity/browser dependencies, desktop session and functioning browser sandbox.
Cross-compilation and unexecuted CI jobs are not runtime evidence. Linux ARM64 remains
outside the initial target. Each platform needs the same three-mode and data gates.

# ADR-017: Windows production staging

Date: 2026-11-21. Scope: authorized Phase 7B, Windows x64.

Implement ADR-015 with Tauri target-named coordinator/Node sidecars and resource
mapping for compiled ESM modules. Pin official maintained Node 24.22.3 and verify
archive checksum plus executable Authenticode. Retain locked Playwright/Zod assets;
do not add a bundler or require global Node. Compile the entry-point import closure
with the existing TypeScript compiler. Exclude acceptance modules by construction.

An explicit Go production build flag selects only the bundled Node path and rejects
arbitrary worker locations before bootstrap. Rust uses Tauri resource resolution.
Windows resource resolution uses extended-length canonical paths. The coordinator
compares existing absolute file identities against its fixed installed worker,
rather than comparing path spellings; a different file or relative path is rejected.
Scrub inherited Node, Playwright, acceptance and WebView debug controls before
children start. No installed test profile/debug port switch is added. Existing
debug drivers remain development-only; installed acceptance uses external Windows
accessibility and the normal authenticated coordinator protocol.

Use one unsigned current-user NSIS installer, preserving user data. WebView2 and
maintained Edge/Chrome remain explicit prerequisites; no silent runtime/browser
downloads. Keep the existing icons and product identity. Other-platform layout
qualification belongs to 7C, not this Windows recipe.

Release measurements and failures must come from the optimized artifact, with
development tools removed from its environment. See
[implementation evidence](../PHASE-7B-IMPLEMENTATION.md). No publication is authorized.

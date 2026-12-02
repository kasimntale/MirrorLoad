# Release runtime dependencies

## Packaged runtime and platform qualification

Native recipes now stage Node 24.22.3 for Windows x64, macOS ARM64/x64 and Linux
x64 with pinned official archive hashes, fresh extraction, architecture/version
checks and inventory verification. Unix binaries retain executable permissions.
Runtime npm dependencies remain locked Playwright 1.64.1 and Zod 4.6.7. Rust
notice inputs come from the native target's locked Cargo graph; all target notices
still require actual inventory review. See [Phase 7C](PHASE-7C-IMPLEMENTATION.md).

| Target | Sidecars | Worker resource location | OS prerequisites | Current qualification |
| --- | --- | --- | --- | --- |
| Windows x64 | Beside host, `.exe` suffix | `resources/workers` under install root | WebView2 and a suitable installed browser for browser modes | Experimental Windows 10 verification with Edge, including normal and forced Stop on the audited candidate |
| macOS ARM64/x64 | `Contents/MacOS`, no suffix | `Contents/Resources/resources/workers` | macOS 14+, WKWebView, `/usr/bin/osascript`; normal signing/Gatekeeper requirements | Not tested; production browser containment gate |
| Ubuntu 24.04 x64 DEB | `/usr/bin`, no suffix | `/usr/lib/MirrorLoad/resources/workers` | WebKitGTK 4.1, GTK, `/usr/bin/zenity`; installed supported browser with sandbox intact | Not tested; production browser containment gate |

The repeated `resources` component preserves Tauri's existing explicit mapping.
Earlier intended layouts below are historical designs. No AppImage, Linux ARM64
or universal macOS bundle is currently selected. Export helpers use absolute paths;
Node never falls back to a global development installation in production.

See [candidate integrity](RELEASING.md) and [known issues](KNOWN-ISSUES.md) for
the exact Windows installer and current qualification boundaries.

The manifest now declares OS and architecture as well as versions and hashes.
Coordinator startup rejects mismatched platform/version and Node binary hashes.
The staging verifier validates all worker inventory hashes and real resolution.
These hashes detect mismatch/corruption; an unsigned mutable manifest is not a
cryptographic publisher trust anchor. Signing and notarization remain unperformed.

Current-input notice resolution and covered-source obligations are recorded in
[the notice inventory](THIRD-PARTY-NOTICES.md). The six November 18 gaps are resolved;
actual Windows packaged-file inclusion is verified in the Phase 7B artifact audits.

Phase 7B implements the selected Windows layout. The historical gap table below
describes the 7A baseline; current results and limitations are in
[the 7B implementation record](PHASE-7B-IMPLEMENTATION.md).

Windows staging now uses Node 24.22.3 x64, Go 1.27.4, compiled ESM workers and
locked Playwright/Zod packages. Tauri resolves resources/workers absolutely and
the coordinator resolves mirrorload-node.exe beside itself. Production never
falls back to PATH or TypeScript source. Node archive/executable verification and
the actual file hashes are recorded in the generated runtime-manifest.json.
Rust/frontend notices include a conservative build-input superset; the two
runtime npm packages are separately identified. Focused installed qualification
passed on the local experimental Windows 10 host; broader reliability and platform
qualification remain separate gates.

| Component | Required installed content | Ownership and current gap |
| --- | --- | --- |
| Tauri host | Native host, embedded React/React DOM frontend and CSS, icons | Rust compiled dependencies; OS webview remains external |
| Windows webview | Maintained WebView2 runtime | Detect prerequisite; consent before installation; not supplied by Edge automation |
| macOS webview | System WKWebView | OS prerequisite; native validation outstanding |
| Linux webview | WebKitGTK 4.1 and distribution system libraries | Declare package dependencies for a chosen distro; no universal Linux claim |
| Coordinator | Architecture-specific Go binary, Go runtime and x/net linked into binary | Tauri externalBin currently bundles this only; CGO disabled |
| Worker runtime | Maintained pinned Node 24 runtime with node:sqlite | Currently global node on PATH for browser, workflows and reporting; must bundle |
| Browser execution | worker, engine, capture, contracts, policy and guided modules; playwright-core and its data/assets; Zod | Current TypeScript source imports workspace packages; production staging absent |
| Guided persistence | workflow-storage-cli, workflow-store, workflow-model and their import closure | Separate short-lived Node process, native per-user workflow directory |
| Reports | report-worker, report-store, report-model and import closure | Long-lived Node process; SQLite included in Node, no external SQLite server |
| Browser executable | Maintained installed Edge or Chrome, or explicitly provisioned compatible Chromium | External prerequisite; no silent downloads; sandbox required |
| Export dialogs | Windows PowerShell/.NET WinForms; macOS osascript; Linux Zenity | Current PATH lookup; verify trusted OS path and prerequisite availability |
| Lifecycle helpers | Windows taskkill; Unix process-group signals | Current taskkill PATH lookup; qualify forced cleanup |
| Data | settings.json, workflow/report SQLite databases and WAL/SHM/owner files | Writable native per-user directories, never installation resources |
| Notices | Apache license, npm/Cargo/Go/Node transitive notices | Full staged-artifact license manifest required before distribution |

Build-only dependencies include Rust/Cargo, Go compiler, npm, TypeScript, Vite,
Tailwind, Tauri CLI, Vitest, testing-library and jsdom. None belongs in the installed
runtime. Node standard modules are runtime dependencies, not separate npm packages.
Production React assets include only their bundled import closure. Playwright must
retain runtime assets and package resolution; blindly bundling its main JS is unsafe.

## Selected layout and resolution contract

Use Tauri target-named external binaries for coordinator and Node. Use Tauri resource
mapping for a versioned workers directory. Rust resolves absolute paths using the
platform resource/executable APIs and passes both runtime and entry-point paths to
Go; no PATH fallback in production. Validate files before reporting readiness.

Windows intended layout: install root contains MirrorLoad.exe, coordinator.exe,
node.exe and resources/workers/{worker.js,workflow-storage-cli.js,report-worker.js,
shared modules,node_modules,package.json,licenses,runtime-manifest.json}.

macOS intended layout: MirrorLoad.app/Contents/MacOS contains host and sidecars;
Contents/Resources/workers contains code/assets/notices. ARM64 and x64 are separate
matched builds unless every binary is deliberately made universal and tested.

Linux intended layout: package-managed host/sidecar locations plus Tauri resource
directory/workers; use the resource resolver rather than assuming /usr/bin is also
the resource directory. Initial target is one qualified x64 Debian/Ubuntu baseline.

Compile application TypeScript to ESM JavaScript preserving module structure and
rewriting .ts imports. Keep playwright-core and Zod as locked production packages
with their assets. This is a deployable module tree, not a single-file bundle.
Exclude tests, diagnostic entry points and acceptance hooks by construction and
verify the staged import closure with the packaged Node executable. No new bundler
dependency is justified for 7A. Choose a maintained exact Node patch during 7B,
verify official archive checksums/signatures, and include its complete license.

Alternatives rejected for the initial beta: rewriting browser/SQLite in Rust or Go
would change working semantics; Node single-executable packaging adds asset and
module-loader complexity; requiring global Node violates installation requirements.
See [Node SEA](https://nodejs.org/api/single-executable-applications.html) and
[Tauri sidecars](https://v2.tauri.app/develop/sidecar/).

Scrub NODE_OPTIONS, NODE_PATH and acceptance/debug environment controls in release
children. Do not expose inspector/CDP ports in the host. Keep private pipe bootstrap,
loopback authentication, immutable target scope and Chromium sandboxing. Ship an
inventory of hashes, versions, architecture, licenses and measured installed sizes.
No package size is claimed before staging. Security updates require a new tested
application/runtime package; system browsers retain their own update mechanism.

## Browser discovery and diagnostics

Current channel selection is msedge/chrome/chromium, delegated to Playwright's
registry; there is no product capability discovery UI. Chromium requires the
matching Playwright cache installation; Edge is not assumed present on macOS/Linux.
Expose detected channel/version and a sandbox-enabled local launch probe. Errors
should distinguish runtime missing, browser missing, launch denied/policy restriction,
low memory, startup deadline, target navigation denial, and unexpected exit.
Report fixed error codes/stages, not raw command lines, paths, cookies or tokens.
Offer official installation guidance and explicit retry; never silent installation.

[Playwright browser guidance](https://playwright.dev/docs/browsers) notes enterprise
policies can affect branded browsers. Windows 10 remains experimentally tested only;
[upstream requirements](https://playwright.dev/docs/intro#system-requirements) list
Windows 11+, macOS 14+ and selected Linux distributions. Shell, HTTP engine and
browser compatibility must be qualified independently. No macOS/Linux runtime or
Windows 11 native result has been established here.

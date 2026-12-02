# Phase 0 environment assessment

## Phase 1 installation update — 2026-10-28

The historical assessment below predates the user's installation authorization.
Official Go 1.27.3 Windows AMD64 and Rust/Cargo 1.99.1 stable MSVC are now installed
and their version commands verified. `rustup show` reports the MSVC target/default
toolchain. Downloads were checked against official checksums. Microsoft-signed
Build Tools 2022 17.14.43 was installed with the C++ workload, MSVC x64/x86 and
Windows SDK 10.0.26100.0; no full Visual Studio IDE was installed. A native C
program including windows.h compiled and ran in the x64 developer environment.

Node 24.15.0, npm 12.0.2, Git 2.48.1 and registered WebView2 155.0.4283.62 were
retained. The host is Windows 10 Pro 22H2, build 19045.7807. The October 2026
Windows patch was identified; ESU license status was not established. Initial
free disk space was about 135 GiB. Installation required normal administrator
approval; no OS security controls were bypassed. Initial installer/network
failures were retried, including an MSI contention error after overlapping
installers; final Go and Build Tools installers exited 0.

Existing shells can retain old PATH values. Project scripts probe standard
Windows installation paths when Go/Cargo are absent from PATH. New terminals
should resolve the installed tools normally. Native macOS/Linux verification
still requires those hosts. See PROGRESS for actual application build results.

## Historical Phase 0 observations

Observed 2026-10-27. This is a sanitized diagnostic record, not machine-specific
application configuration. No host/user identifiers or credential paths are stored.

| Item | Observation |
| --- | --- |
| Repository | Initially only `.git`; unborn `master`, no commits, no configured remotes |
| Existing instructions/application | No AGENTS, product, architecture, progress or implementation files existed |
| OS | Microsoft Windows 10 Pro, 10.0.19045, 64-bit |
| Logical CPUs | 4 |
| Visible memory | 8,260,716 KiB (about 7.88 GiB) |
| Available memory at sample | 2,200,644 KiB (about 2.10 GiB), transient |
| Workspace volume free space | 145,713,651,712 bytes (about 135.71 GiB), transient |
| Git | 2.48.1.windows.1 |
| Node | v24.15.0 |
| npm | 12.0.2 |
| Go, rustc, cargo, python | Commands not found on current PATH; installation elsewhere not ruled out |
| Native C++ build tools/WebView2 | Not verified |
| Chromium/Playwright | Not installed or probed for this project |
| macOS/Linux runtimes | Not available for validation in this session |

Inspection used repository listing, `rg --files`, Git status/log/remotes, tool version
commands and read-only Windows CIM queries. Initial sandbox CIM queries returned
access denied; approved read-only queries succeeded. The initial disk query was
inconclusive and its zero/blank values were discarded. No packages were installed.

Go/Rust and native prerequisites are Phase 1 readiness tasks, not Phase 0 blockers.
Windows 10 browser dependency support is unresolved in ADR-006. Hardware readings
do not justify any concurrency promise. No benchmarks or runtime compatibility
tests were run. Git history/publishing remains a maintainer action; Phase 0 delivers
reviewable local files without changing remote configuration.

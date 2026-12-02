# MirrorLoad

**Local HTTP and browser testing for authorized targets.**

MirrorLoad is a desktop tool for exercising development and staging workloads, observing isolated sessions, and keeping test results on the machine that ran them.

[![Apache License 2.0](https://img.shields.io/badge/license-Apache%202.0-blue)](LICENSE)
[![Windows 10 x64 experimental](https://img.shields.io/badge/Windows%2010%20x64-experimental-356789)](docs/KNOWN-ISSUES.md)
[![Local private beta candidate](https://img.shields.io/badge/beta-local%20candidate-6b7280)](docs/RELEASING.md)

![Installed MirrorLoad dashboard showing coordinator readiness, hardware, and the current resource profile](docs/assets/screenshots/dashboard.png)

## Overview

MirrorLoad is for developers and QA teams testing systems they own or have explicit permission to test. Use Independent User Mode to exercise HTTP navigation with separate sessions. Use browser modes when the scenario depends on JavaScript or a sequence of visible interactions. All three modes put outcomes in the same local report history.

## Key features

| Capability | What the app does |
| --- | --- |
| Independent HTTP users | Sends authorized GET requests with per-session cookies, pacing, and navigation controls |
| Master Mirror Mode | Replays supported actions from a managed Chromium master in separate worker contexts |
| Guided Independent Mode | Records, edits, saves, validates, and runs supported workflows |
| Session isolation | Keeps HTTP cookie jars and browser contexts separate |
| Configurable limits | Applies session counts, request rates, durations, timeouts, and native resource admission |
| Live metrics | Shows measured requests, errors, active sessions, and available client resource samples |
| Reporting | Stores local run history and workflows in SQLite and exports reports as JSON, CSV, or HTML |
| Stop and cleanup | Cancels work and uses bounded cleanup for owned browser processes on Windows |

## Screenshots

The gallery shows the installed Windows candidate. Counts and timings shown in the run views are example observations from the built-in loopback fixture.

| Live performance | Report history |
| --- | --- |
| [![Performance view showing measured requests, timings, and one active fixture session](docs/assets/screenshots/live-performance.png)](docs/assets/screenshots/live-performance.png) | [![Reports view showing local test history and a saved Independent run stopped by the user](docs/assets/screenshots/reports.png)](docs/assets/screenshots/reports.png) |

## Installation and beta download

The installer was experimentally verified on **Windows 10 Pro x64, build 19045**. The installed app identifies as `0.1.0`. The proposed GitHub pre-release tag is `v0.1.0-beta.1`.

1. Once the pre-release is published, open [GitHub Releases](https://github.com/kasimntale/MirrorLoad/releases) and download `MirrorLoad_0.1.0_x64-setup.exe` and `SHA256SUMS.txt` from `v0.1.0-beta.1`.
2. From PowerShell in the download folder, run `Get-FileHash -Algorithm SHA256 -LiteralPath .\MirrorLoad_0.1.0_x64-setup.exe`. Check that all 64 hexadecimal digits match the installer entry in `SHA256SUMS.txt` and the [candidate integrity record](docs/RELEASING.md).
3. Make sure the Microsoft Edge **WebView2 Evergreen Runtime** is installed. Mirror and Guided modes also require a compatible installed browser. The installed browser-mode verification used Microsoft Edge.
4. Run the unsigned current-user installer, open **MirrorLoad** from Start, and follow the quick start below to run the local fixture. If Windows or organizational policy blocks installation, contact the maintainer.

The installer bundles the coordinator and Node runtime. Node, Go, Rust, and the C++ build tools are source-development requirements. [Windows beta guide](docs/WINDOWS-BETA.md)

## Quick start

1. Open **MirrorLoad** and wait for **Coordinator ready** on **Dashboard**. If reporting is still initializing, wait for its notice to clear.
2. Open **New Test**, then choose **Use local fixture**.
3. In **Execution mode**, keep **Independent HTTP users**, set **Virtual users** to `1`, and choose **Start test**.
4. Open **Live Sessions** or **Performance** to see measured activity. Choose **Stop test** in the active run banner.
5. Open **Reports**, choose **Open report**, then select **Export JSON**, **Export CSV**, or **Export HTML** and save the file locally.

## Testing modes

### Independent User Mode

Use **New Test** to check HTTP navigation, cookies, and request behavior with separate virtual users. Set **Navigation mode**, **Maximum requests per second**, and the duration to match the authorized test. These sessions issue HTTP requests without rendering pages or executing JavaScript.

![New Test showing the built-in loopback fixture and one configured Independent HTTP user](docs/assets/screenshots/independent-mode.png)

### Master Mirror Mode

In **Master Browser**, select **Master Mirror Mode** and choose **Use browser fixture**. Start with one worker and a detected browser channel. Choose **Start mirroring**, interact with the managed master window, and inspect worker outcomes. This is useful for checking whether supported navigation and UI actions reproduce across isolated browser contexts. Use **Stop mirroring** to end the run.

![Master Browser configuration in Master Mirror Mode with the authorized local browser fixture](docs/assets/screenshots/master-mirror.png)

### Guided Independent Mode

In **Master Browser**, select **Guided Independent Mode**, choose **Use browser fixture**, and select **Open managed recorder**. Use **Start Recording** and **Stop Recording** to capture a fixture interaction. Choose **Save Workflow**, then **Validate workflow** before selecting **Start independent execution**. Use **Emergency Stop** to cancel browser work. Sensitive fields, form submission, and transactions are outside the supported workflow scope.

![Guided Independent Mode showing the workflow library, recording controls, and execution settings](docs/assets/screenshots/guided-mode.png)

[Detailed mode, Stop, and recovery instructions](docs/WINDOWS-BETA.md)

## Architecture

```mermaid
flowchart LR
    UI[React frontend] --> Host[Tauri / Rust desktop host]
    Host -->|Authenticated loopback IPC| Go[Go coordinator]
    Go --> HTTP[Independent HTTP sessions]
    Go --> Browser[Bundled Node + Playwright workers]
    Go --> Reporting[Bundled Node reporting adapter]
    Reporting --> DB[(Local SQLite reports)]
```

The Rust host resolves native paths, supervises the coordinator, and owns desktop lifecycle. Go enforces scope and execution budgets, runs HTTP sessions, and supervises the browser and reporting workers. Playwright owns browser contexts and action execution. The separate reporting adapter persists observations to SQLite. Windows Job Objects contain owned processes and support bounded cleanup. [Architecture](docs/ARCHITECTURE.md)

## Safety and authorization

Test the built-in fixture or obtain permission for the target origin, paths, timing, and load. MirrorLoad checks authorization and enforces path and resource limits. Browser runs use the Chromium sandbox. Browser Stop revokes run network access before shutting down owned browser processes. If forced cleanup is required, the run records failure. [Security design](docs/SECURITY_DESIGN.md)

## Development

Source builds use Node 24 (`>=24.15.0 <25`), Go 1.27.4, the pinned Rust toolchain, and Tauri platform prerequisites. On Windows those include MSVC Build Tools, a Windows SDK, and WebView2. From the repository root:

```sh
npm ci
npm run check:docs
npm run typecheck
npm test
npm run coordinator:test
npm run desktop:dev
```

Use `npm run desktop:build -- --debug` for an embedded debug build. The Windows installer has a separate staging and packaging process. [Development setup](docs/DEVELOPMENT.md) · [Testing](docs/TESTING.md) · [Release instructions](docs/RELEASING.md)

## Known limitations

- Windows 10 x64 is experimentally verified with an unsigned installer. Windows 11, macOS, and Linux remain unqualified.
- Browser modes depend on a suitable installed browser. Historical browser shutdown stalls can reach the bounded forced-cleanup fallback.
- Installed keyboard navigation and Stop have focused checks. Narrow layouts, themes, text scaling, visual focus, and screen-reader coverage remain open.
- The fixture results establish behavior for the tested runs. Supported maximum throughput remains unqualified.

[Compatibility and known issues](docs/KNOWN-ISSUES.md)

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for source setup, fixture testing, and local review boundaries.

## Security

Use the private reporting process in [SECURITY.md](SECURITY.md). Review exports and screenshots for sensitive data before sharing them.

## License and acknowledgments

MirrorLoad uses the [Apache License 2.0](LICENSE). See the [third-party notices](docs/THIRD-PARTY-NOTICES.md) for the bundled runtimes and dependency notices.

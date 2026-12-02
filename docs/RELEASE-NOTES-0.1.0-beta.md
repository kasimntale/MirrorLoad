# MirrorLoad 0.1.0 — Windows Experimental Beta

The GitHub pre-release tag is `v0.1.0-beta.1`. The installer and app identify
as version `0.1.0`.

## What's included

- **Independent User Mode** runs isolated HTTP sessions with authorized GET
  navigation, pacing, resource limits and measured outcomes.
- **Master Mirror Mode** replays supported actions from a managed Chromium master
  in separate browser contexts.
- **Guided Independent Mode** records, saves and validates local workflows for
  independent execution.
- **Reports** provides local history, sampled metrics and JSON, CSV and HTML
  export. Restart can recover the last committed observations of an interrupted run.
- **Windows reliability** includes overlapping coordinator and WebView startup,
  explicit normal and forced Stop outcomes, and bounded owned-process cleanup.

## Installation and compatibility

- Experimentally verified on **Windows 10 Pro x64, build 19045**. Windows 11,
  macOS, and Linux remain unqualified.
- Download `MirrorLoad_0.1.0_x64-setup.exe` and `SHA256SUMS.txt`. Verify the
  SHA-256 before running the unsigned current-user installer. See the
  [Windows beta guide](WINDOWS-BETA.md) for installation and the local fixture.
- The Microsoft Edge WebView2 Evergreen Runtime is required. Browser modes also
  need a compatible installed browser. Installed browser-mode tests used Edge.

## Known issues and feedback

- Test only targets you own or have explicit permission to test. Concurrency
  and resource safeguards apply to all runs.
- Browser shutdown may occasionally require bounded forced cleanup. When it
  does, the app records the outcome as a failure.
- This is an experimental beta. Defects are possible, and published fixture
  results apply to the verified test host. See the [known issues](KNOWN-ISSUES.md).
- Report bugs privately through the verified maintainer contact. Share the
  version, Windows build, affected mode and minimal fixture steps. Keep
  credentials, cookies, tokens, private URLs, reports and profiles out of
  public issues. See the [security policy](../SECURITY.md).

[Candidate integrity](RELEASING.md#current-candidate-integrity) ·
[Third-party notices](THIRD-PARTY-NOTICES.md)

# Beta compatibility and known issues

| Platform | Qualification |
| --- | --- |
| Windows 10 Pro x64, build 19045 | Experimental local installed verification for the unsigned NSIS candidate. The browser runs used Edge 158.0.4370.45. |
| Windows 11 x64 | Native installation and operation unqualified. |
| macOS ARM64 and Intel | Native installation and operation unqualified. Production browser execution remains gated pending native process containment. |
| Linux x64 | Native installation and operation unqualified. Production browser execution remains gated pending native process containment. |
| Linux ARM64 and other architectures | Outside the candidate scope. |

- WebView2 is required. Browser modes also require a suitable installed
  browser. Chrome discovery is available, with installed workload evidence
  recorded for Edge. Windows 10 browser operation is experimental.
- The installer is unsigned. Integrity is documented with SHA-256 and an
  installed inventory. Any approved update is a separately verified installer.
- Browser shutdown can use bounded forced cleanup. The run records failure
  when this happens. Historical graceful-close stalls and slow startups are
  retained in the verification record. The corrected candidate passed ten
  serial startup cycles and the final three-mode run on the test host.
- Browser workflows cover supported, authorized interactions. Sensitive fields,
  form submission and transactions are disabled. Saved edits require
  revalidation. Reused fixture workflows may need the currently authorized origin.
- Memory and resource limits depend on the current host. The controlled fixture
  runs do not establish a supported throughput or concurrency rating. Reports
  describe client observations, with missing data shown explicitly.
- Installed keyboard navigation, Independent Stop and Guided Emergency Stop
  have focused evidence. Narrow layout, theme rendering, text scaling, visual
  focus and screen-reader behavior remain open checks.
- The draft tester pack depends on the organizer providing a verified private
  reporting contact at invitation time. See [SECURITY.md](../SECURITY.md).

[Phase 7D evidence](PHASE-7D-IMPLEMENTATION.md) · [Windows beta guide](WINDOWS-BETA.md)

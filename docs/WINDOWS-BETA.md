# Windows experimental beta guide

The candidate has experimental verification on Windows 10 Pro x64, build
19045. See the [compatibility matrix and known issues](KNOWN-ISSUES.md)
before installing.

## Install and launch

1. Once `v0.1.0-beta.1` is available on
   [GitHub Releases](https://github.com/kasimntale/MirrorLoad/releases),
   download `MirrorLoad_0.1.0_x64-setup.exe` and `SHA256SUMS.txt`. Check
   the installer SHA-256 against the checksum file and the
   [candidate record](RELEASING.md). Follow the organizer's verified
   instructions for any separately approved private copy.
2. Make sure Microsoft Edge **WebView2 Evergreen Runtime** is installed. If
   it is missing, use the official [Microsoft WebView2 download](https://developer.microsoft.com/en-us/microsoft-edge/webview2/)
   or ask your administrator. Browser modes also need a suitable installed browser.
   Microsoft Edge was used for the installed browser-mode checks.
3. Run `MirrorLoad_0.1.0_x64-setup.exe` under your Windows account. The installer
   is unsigned. If Windows or your organization's policy blocks it, contact the
   organizer. The program bundles Node and the coordinator. End users do not
   need a global Node, Go or Rust installation.
4. Open **MirrorLoad** from Start. On **Dashboard**, wait for **Coordinator ready**
   and look for any service or hardware messages. Use **Refresh status** to
   check again. Verify browser detection under **Master Browser** → **Browser
   runtime and synchronization** → **Browser channel**. Detection confirms a
   browser executable is present. Launch compatibility is checked during use.

## First run with the built-in fixture

1. Open **New Test** and choose **Use local fixture**. It starts a loopback-only
   website and shows the authorized origin, paths, limits and expiry.
2. Keep **Independent HTTP users**, set **Virtual users** to `1`, and start the
   test. These sessions issue HTTP requests without rendering a browser.
3. Observe the run in **Live Sessions** or **Performance**. Use the **Stop test**
   banner while the run is active, then check the terminal state.
4. Open **Reports**, choose **Open report**, and review the result. A quickly
   stopped run may have limited data. `Not measured` identifies missing samples.

Keep the first test local. For a separate target, obtain explicit authorization
for the origin, paths, concurrency, rate and test window before starting.
MirrorLoad verifies an authorization document for public HTTPS development or
staging targets. Use the authorization controls in the selected mode.

## Choose a mode

- **Independent User** uses **New Test**. Choose the start page or safe discovered
  links, set the session count and request-rate limit, and use **Start test**.
- **Master Mirror** uses **Master Browser** → **Master Mirror Mode**. Choose
  **Use browser fixture**, select a detected channel, and start with one worker.
  Use **Start mirroring**, navigate in the managed master window, and inspect the
  replay outcomes. Use **Stop mirroring** to end the run.
- **Guided Independent** uses **Master Browser** → **Guided Independent Mode**.
  Authorize the fixture, select a detected channel and choose **Open managed
  recorder**. Choose **Start Recording**, follow a safe fixture link in the
  managed window, then choose **Stop Recording** and **Save Workflow**. Validate
  the saved revision, select the validated workflow and choose **Start
  independent execution**. Use **Emergency Stop** to stop starting or running
  browser work. **Stop Recording** ends capture. It does not stop the engine.

## Reports, Stop and recovery

In **Reports**, filter by mode or state, choose **Open report**, and use
**Export JSON**, **Export CSV** or **Export HTML**. Pick a local destination in
the Windows save dialog. Reports can include target origins, timestamps and
run configuration. Review any export before sending it to anyone.

Use the active run banner to stop work. A stalled browser close can trigger
bounded process cleanup. A forced cleanup appears as a failed run, even when
owned browser processes exit successfully. If cleanup is unconfirmed, close
MirrorLoad and inspect the result before trying another run. An interrupted run
can retain its last committed observations after restart. Interrupted runs do
not resume automatically.

## Troubleshooting and uninstall

| Symptom | What to check |
| --- | --- |
| Window fails to open | Check Windows x64, WebView2 and whether policy allows the unsigned installer. |
| Coordinator unavailable | Note the displayed error, close the app and relaunch once. Record repeated failures. |
| Browser unavailable | Check the installed browser and selected channel. MirrorLoad does not download a browser for you. |
| Resource admission refused | Close other heavy applications or reduce the number of sessions or workers. Let available-memory checks govern admission. |
| Scope or validation refused | Refresh authorization, check exact paths and revalidate the saved revision before Guided playback. |
| Reporting or export error | Check per-user storage access, disk space and the selected export folder. Save the error text and restart after closing the app. |

Stop active runs and close MirrorLoad before uninstalling. Export important
reports first. If you need the databases or workflows, copy the per-user
`%APPDATA%\org.mirrorload.desktop` directory while MirrorLoad is closed.
Windows also keeps local WebView data under `%LOCALAPPDATA%\org.mirrorload.desktop`.
Uninstall **MirrorLoad** from Windows **Settings → Apps → Apps & features**.
If the entry is missing, use `uninstall.exe` in the folder where you installed
this candidate. Leave **Delete app data** unchecked to retain reports,
workflows and settings. [Installer lifecycle evidence](PHASE-7B-IMPLEMENTATION.md)

## Send feedback privately

Use the verified private contact supplied by the beta organizer. Include the
installed version, installer checksum, Windows version/build, browser version
and channel, mode, small fixture reproduction, expected and actual results, and
the visible error or Stop outcome. A short, reviewed screenshot may help.

Keep passwords, tokens, cookies, authorization challenges, personal data,
private URLs, entire logs, databases and browser profiles private. MirrorLoad
does not automatically upload diagnostics. Use the separate
[security reporting guidance](../SECURITY.md) for potential vulnerabilities.

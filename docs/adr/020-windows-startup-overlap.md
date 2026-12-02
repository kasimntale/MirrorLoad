# ADR-020 — Windows coordinator and WebView startup

Phase 7D, 2026-12-02. Tauri 2.12.5 builds automatically configured webviews
before calling application setup. MirrorLoad used that callback to start the
local coordinator. Slow Windows WebView initialization therefore postponed
process creation for the authenticated coordinator. The retained delayed run
created its first WebView2 process at 1.625 s and the coordinator at 39.162 s.

On Windows, keep the configured window settings and move window construction
into setup. Register native application state and start the owned coordinator
thread before constructing the configured windows. The window can still load
while the coordinator bootstraps or if it fails. Keep the existing IPC
validation, runtime checks, deadlines and Job Object ownership.

Write fixed stage names and timestamps to inherited stderr. Include creation
boundaries, successful bootstrap validation and the initial health result. The
installed probe measures actual coordinator readiness from the structured Go
log and records separately when UI Automation sees the ready label. No test
environment switch, listening port or credential is added.

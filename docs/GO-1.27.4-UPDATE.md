# Go 1.27.4 security update approval record

Prepared November 19, 2026; installation and focused verification explicitly
approved by the user in the following continuation. Phase 7B is not authorized.

Official [release history](https://go.dev/doc/devel/release#go1.27.4) lists the
November 10 security update. The [official download metadata](https://go.dev/dl/?mode=json&include=all)
identifies the Windows amd64 installer:

- URL: https://go.dev/dl/go1.27.4.windows-amd64.msi
- Size: 66,203,648 bytes.
- SHA-256: `ae9e383a027ac83c227efd0be3173bf98bccfa5d966a206dff7998f4a3d8449c`.
- Local preparation: `artifacts/go-update-1.27.4/`; verification result is recorded
  separately after the complete download, never inferred from the URL.

Verified: downloaded bytes match the official SHA-256 and exact size above.
Windows Authenticode status is Valid; signer is Google LLC.
Evidence: artifacts/go-update-1.27.4/official-metadata.json and verification.json.
At preparation the MSI remained unexecuted. The initial sandbox network denial was followed by
an approved download/verification outside the sandbox; that approval did not
authorize installation.

## Exact work after explicit approval

The first silent install returned 1603; its log identifies error 1730 when removing
the existing per-machine 1.27.3 installation without administrator elevation.
The approved update was relaunched using Windows RunAs elevation, retaining a
separate install-elevated.log. No failed attempt is recorded as remediation.

The elevated installation succeeded with exit code 0. The effective compiler is
go1.27.4 windows/amd64. Coordinator tests/vet and the desktop debug rebuild passed.
All three coordinator copies (development, target-named and beside the desktop)
report go1.27.4 via `go version -m`; their identical SHA-256 is
`948430ad777bda4264016407737a0981b585b22d23cf576c50119e535205708c`.
Evidence: artifacts/go-update-1.27.4/install-elevated-result.json,
binary-versions.json and binary-hashes.json in that directory.
The rebuild included frontend typecheck/build and native compilation (2m50s).
The module floor is now 1.27.4; x/net remains v0.62.0.

Coordinator smoke passed ten isolated sessions and 57 reconciled requests,
authentication, EOF shutdown and port closure. Go tests include the detached-child
Job cleanup/unrelated-sibling canary and blocked-write Stop cases. Both post-update
slow-close/lost-ack cases passed with explicit failed/forced outcomes and observed
descendant exits in
artifacts/browser-lifecycle/1795107775162-10293e64-36ea-4c40-b104-efca4cf3b21d.
The OSV refresh artifacts/advisories/1795084110735 queried 248 entries and no longer
matched GO-2026-6859; only the previously assessed informational chrono advisory
remains. Version matching is not a reachability or vulnerability-absence proof.
The post-install notice inventory artifacts/license-review/1795085319591 has 255
entries, zero missing notices and Go runtime 1.27.4; the portable copy is updated.

Post-update Independent passed (artifacts/native-smoke/1795107870794, ten sessions,
90 requests). Mirror passed after correcting its stopped-only harness assertion
(artifacts/native-browser/1795108111098, two workers, 39 requests). Guided passed
(artifacts/native-guided/1795108213306, two workers, 17 actions, 49 requests).
All passing native runs include reporting and cleanup checks. However, the prior
Mirror attempt artifacts/native-browser/1795107952009 also exposed an unexplained
closing reporting pipe. That retained failure keeps 7A incomplete; the security
update itself is installed and verified. See PROGRESS for the specific correction.

1. Recheck the installer hash against saved official metadata, install the official
   MSI, then confirm the effective `go version` is `go1.27.4 windows/amd64`.
2. Update the Go module toolchain floor to 1.27.4 without upgrading x/net or other
   dependencies. Run coordinator tests/vet and rebuild both coordinator copies.
3. Rebuild the debug desktop and inspect `go version -m` on the development and
   target-named sidecar binaries; do not count old 1.27.3 binaries as remediated.
4. Run coordinator smoke, targeted blocked-write/owned-Job tests, slow-close and
   lost-ack cases, and one serial Independent/Mirror/Guided native pass. Retain any
   failures. Confirm failed graceful shutdown remains failed with forced cleanup
   and zero active Job members, and the unrelated-process canary survives.
5. Refresh the Go advisory and notice inventory and record actual binary versions,
   test evidence and remaining limitations in progress/audit/checklist.

The update does not authorize Phase 7B, packaging, publication or distribution.

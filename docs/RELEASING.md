# Release requirements

Phase 7E prepares the beta packet locally. Publication and tester distribution
require separate approval. Signing and notarization are not configured.

## Current candidate integrity

| Field | Value |
| --- | --- |
| Draft label | `0.1.0-beta` |
| Proposed GitHub pre-release tag | `v0.1.0-beta.1` |
| Installed product version | `0.1.0` |
| Installer | `MirrorLoad_0.1.0_x64-setup.exe` |
| Size | 29,810,885 bytes |
| SHA-256 | `81c95c2ce3917e96d5a9cc50ab4bc34dcfadae709ce97fb2195599b6af5744e0` |
| Packaging | Unsigned, current-user NSIS installer |
| Verified scope | Experimental Windows 10 Pro x64, build 19045 |

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath .\MirrorLoad_0.1.0_x64-setup.exe
```

Compare the full digest against the record provided by the verified organizer.
A matching digest establishes byte identity with the audited candidate. The
installer has no publisher signature. Bundled Node is verified separately.
The local ignored `artifacts/beta-0.1.0` directory holds the checksum file,
installed file inventory, runtime manifest and build-input notice inventory.
The file inventory lists actual installed relative paths, sizes and digests.
The build-input inventory includes build-time dependencies as well as runtime
inputs. See the [Windows beta guide](WINDOWS-BETA.md),
[draft release notes](RELEASE-NOTES-0.1.0-beta.md) and
[release-readiness checklist](RELEASE-READINESS-CHECKLIST.md).

## Future source-archive review

Assemble any approved source archive from an explicit list of reviewed source
files, manifests and lockfiles, project docs, license notices and build scripts.
Review the final file list before packaging. Exclude `.git`, local editor or agent
settings, `.env` files, keys, `node_modules`, native `target` and `binaries`,
frontend `dist`, `release-workers`, `artifacts`, logs, reports, profiles and test
databases. Ignore rules alone do not filter a folder copied into a ZIP.

### GitHub publication checklist

- [ ] Review the final source file list and exclude installers, archives,
  generated output, local settings, test evidence, and user data.
- [ ] Recheck source and screenshots for credentials, private paths, private
  URLs, and identifying metadata. Verify local links and license notices.
- [ ] Configure and verify private security reporting and a conduct contact
  on the approved repository. Review any existing Git history before pushing.
- [ ] Obtain explicit approval for source publication. Obtain separate
  approval for uploads and tester distribution of the Windows installer.

## Gates for any broader release

1. Resolve platform/dependency conflicts and publish a per-mode OS/architecture
   support matrix backed by native runtime tests, including Windows 10 disposition.
2. Pin and lock Go/Rust/Node/frontend/Playwright dependencies and matching Chromium.
   Build sidecars for each target; include runtime assets, not just launcher binaries.
3. Validate clean-machine install, launch, local fixture test, stop, crash cleanup,
   restart, backup/restore, upgrade and uninstall. Verify offline core operation
   after installation and document any initial browser/runtime download separately.
4. Evaluate Windows installer formats, macOS app/DMG signing and notarization, and
   Linux formats/distro baseline. Store signing material only in protected release
   credentials; code-signing/distribution costs must not become a core subscription.
5. Run unit/contract/integration/security/dependency/license checks and platform
   suites. Produce checksums, SBOM, third-party notices and build provenance.
   Verify Chromium/runtime redistribution obligations and SQLite bundled version.
6. Document known limits, actual benchmark hardware/results, release notes,
   supported workflows and client-side measurement semantics. No fabricated badges.
7. Configure private security reporting and conduct contact on the real repository;
   verify those channels. Require reviewed release approval and protected CI.
8. Publish only after explicit authorization. Test downloaded artifacts and retain
   rollback packages; irreversible schema upgrades require a verified backup path.

There is no CI badge or claimed CI result. macOS/Linux build success alone never
fulfills runtime gates. Recheck hosted-runner availability, especially Intel macOS,
before enabling the workflow; runner labels and lifecycles can change.

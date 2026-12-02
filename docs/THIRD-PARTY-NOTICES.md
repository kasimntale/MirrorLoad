# Release notice and covered-source inventory

The Windows candidate's actual notices are under `resources/workers/licenses`
within the installation. Its current Node license is `node-v24.22.3-LICENSE.txt`.
See [candidate integrity](RELEASING.md) for the exact local file and input inventories.

The historical [255-entry Phase 7A inventory](third-party/inventory.json) records Windows
Cargo, production npm, Go and Node inputs. It includes build dependencies and is
not a claim that every entry ships. [Supplement provenance](third-party/provenance.json)
records exact revisions, original download URLs, byte counts and SHA-256 hashes.
Run `node scripts/review-license-files.mjs` to check the six supplements against
their recorded hashes and regenerate the local inventory.

## Six resolved notice gaps

| Input | Applicable terms and retained material |
| --- | --- |
| alloc-stdlib 0.3.0 | BSD-3-Clause; retain Dropbox copyright, conditions and disclaimer in binary documentation/materials. [Full notice](third-party/alloc-stdlib-0.3.0-LICENSE.txt) comes from its Cargo-recorded upstream revision. No endorsement rights. |
| selectors 0.38.0 | MPL-2.0 is present in source-file headers even though a top-level license is absent. Retain those headers, provide [MPL text](third-party/selectors-0.38.0-LICENSE.txt) and the covered-source notice below. |
| webview2-com 0.39.1 | MIT; retain Bill Avery copyright and permission/disclaimer. [Exact-revision license](third-party/webview2-com-0.39.1-LICENSE.txt). |
| webview2-com-macros 0.8.1 | MIT; same obligations, including generated code where applicable. [Exact-revision license](third-party/webview2-com-macros-0.8.1-LICENSE.txt). |
| webview2-com-sys 0.39.1 | MIT bindings [license](third-party/webview2-com-sys-0.39.1-LICENSE.txt), plus the Microsoft loader notice described below. |
| Node v24.15.0 (historical) | The [complete development-runtime LICENSE](third-party/node-v24.15.0-LICENSE.txt) is retained for the older reviewed input. The installer includes the full license for its bundled Node version. |

The WebView2 bindings embed Microsoft's SDK loader on MSVC. The exact upstream
revision identifies SDK 1.0.3800.47. Its [NuGet license](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.3800.47/License)
is retained as [Microsoft's notice](third-party/webview2-sdk-1.0.3800.47-LICENSE.txt).
Preserve its copyright, conditions and disclaimer with binary materials. This
does not authorize bundling branded Edge or equate the loader with the installed
WebView2 browser runtime.

## Covered-source notice for recipients

The following components are governed by Mozilla Public License 2.0. Their Source
Code Form is available at the exact-version links below. The MPL grants recipients
rights to that source which MirrorLoad's own license does not restrict. Preserve
all notices in those sources. MirrorLoad has made no changes to these dependencies
in this correction.

All five cached source archives were verified against Cargo.lock checksums;
[source provenance](third-party/mpl-source-provenance.json) records the hashes.

| Component | Exact Source Code Form |
| --- | --- |
| cssparser 0.37.0 | [Source archive](https://static.crates.io/crates/cssparser/cssparser-0.37.0.crate) |
| cssparser-macros 0.7.1 | [Source archive](https://static.crates.io/crates/cssparser-macros/cssparser-macros-0.7.1.crate) |
| dtoa-short 0.3.5 | [Source archive](https://static.crates.io/crates/dtoa-short/dtoa-short-0.3.5.crate) |
| option-ext 0.2.0 | [Source archive](https://static.crates.io/crates/option-ext/option-ext-0.2.0.crate) |
| selectors 0.38.0 | [Source archive](https://static.crates.io/crates/selectors/selectors-0.38.0.crate) |

See [MPL sections 3.1-3.4](https://www.mozilla.org/en-US/MPL/2.0/). Include this
source-location notice and the license with any eventual executable distribution;
ensure source remains available by reasonable timely means. If covered files are
modified later, supply those modifications under MPL too. Retain source archives
matching Cargo.lock checksums when preparing the eventual candidate.

## Candidate handoff

The six mechanical gaps are resolved for current inputs. During authorized 7B
staging, collect the inventory's license/NOTICE files for the actual artifact,
include these supplements and the covered-source notice, and verify exact runtime
versions and source availability. Preserve BSD/MIT copyright and disclaimers,
Apache-2.0 LICENSE and applicable NOTICE attribution, and the recorded Unicode/Zlib
terms. License alternatives must follow the selected expression; do not discard
notices simply because an alternative is permissive. Re-inventory Go after its
approved update. Installer inclusion, other-platform inventories and final artifact
SBOM remain candidate gates, not completed by this source-level review.

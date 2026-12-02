# Contributing to MirrorLoad

Start with [progress](docs/PROGRESS.md),
[product specification](docs/PRODUCT_SPEC.md) and [AGENTS.md](AGENTS.md).
Discuss changes against the authorized milestone; do not implement future phases
without approval. Small, focused changes with clear rationale are easier to review.

Use [development setup](docs/DEVELOPMENT.md) and run `node scripts/check-docs.mjs`.
Include actual verification results, known gaps and relevant docs in each change.
For behavior changes, cover the affected success and failure paths using the owned
loopback fixture. Keep dependency lockfiles current when dependencies change.
Share only sanitized evidence and preserve user changes.

The current workspace uses local review. Follow the version-control and release
boundaries in [AGENTS.md](AGENTS.md) and report only checks you actually ran.
Keep architectural choices in [DECISIONS.md](docs/DECISIONS.md).
Contributions are provided under the project's [Apache-2.0 license](LICENSE).
Follow the [Code of Conduct](CODE_OF_CONDUCT.md) and use the private reporting
guidance in [SECURITY.md](SECURITY.md) for vulnerabilities.

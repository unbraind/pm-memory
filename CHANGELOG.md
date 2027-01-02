# Changelog

## Unreleased

### Added

- Require pm 2027.1.2 and register all fields in one call, so the first remembered fact in a large tracker takes seconds ([pm-memory-add-fields-once](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-add-fields-once.toon))

## 2027.1.2 - 2027-01-02

### Security

- Use a patched glob in the coverage tool ([pm-memory-glob-15](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/chores/pm-memory-glob-15.toon))

### Dependencies

- Bump tar and @unbrained/pm-cli ([#235](https://github.com/unbraind/pm-memory/pull/235))

## 2027.1.1 - 2027-01-01

### Dependencies

- Bump jscpd ([#230](https://github.com/unbraind/pm-memory/pull/230))

## 2026.12.31 - 2026-12-31

### Fixed

- pm-memory cannot be installed with the pm versions of 2027 ([pm-memory-peer-range-2027](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-peer-range-2027.toon))

### Dependencies

- Bump minimatch from 11.0.12 to 11.0.31 ([#228](https://github.com/unbraind/pm-memory/pull/228))

## 2026.12.30 - 2026-12-30

### Fixed

- Make the first pm-memory session work ([pm-memory-first-use](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-first-use.toon))
- Run the Bun gate of CI Deep at quick depth ([pm-memory-quick-bun-gate](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-quick-bun-gate.toon))
- Work with pm 2026.12.29 ([pm-memory-pm-2026-12-29](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-pm-2026-12-29.toon))

### Closed

- Closed: Lexical recall treats unrelated words with a common prefix as inflections ([pm-memory-github-f33c4a70a040-211](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-211.toon))

## 2026.12.29 - 2026-12-29

### Fixed

- A memory with data without spaces holds up the check ([pm-memory-linear-claims](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-linear-claims.toon))
- Recall takes police for policy ([pm-memory-lookalike-words](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-lookalike-words.toon))

### Dependencies

- Bump @babel/eslint-parser ([#215](https://github.com/unbraind/pm-memory/pull/215))
- Bump unbraind/pm-ops/.github/workflows/daily-release.yml ([#213](https://github.com/unbraind/pm-memory/pull/213))
- Bump the pm-toolchain group with 3 updates ([#214](https://github.com/unbraind/pm-memory/pull/214))

## 2026.12.28 - 2026-12-28

### Added

- Recall finds other forms of a word and leaves out the unrelated ([pm-memory-recall-word-forms](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-recall-word-forms.toon))

## 2026.12.27 - 2026-12-27

No changes.

## 2026.12.26 - 2026-12-26

### Other

- Use TypeScript 7.1.2 and jscpd 5.4.4 ([pm-memory-ts71](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/chores/pm-memory-ts71.toon))
- Adopt the released reusable Daily Release caller ([pm-memory-release-caller-rollout](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-release-caller-rollout.toon)) (recorded late, declared release v2026.11.14)

### Closed

- Closed: Verify clone-local extension host skew before tracker health certification ([pm-memory-ci-health-skew](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-ci-health-skew.toon)) (recorded late, declared release v2026.11.14)

## 2026.12.25 - 2026-12-25

### Added

- Federate recall across explicitly selected trackers ([pm-memory-recall-federation](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-recall-federation.toon)) (recorded late, declared release v2026.11.21)
- Measure secondary local embedding model quality ([pm-memory-qgiq](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-qgiq.toon)) (recorded late, declared release v2026.10.28)
- Report stale or contradictory knowledge in task recall ([pm-memory-recall-freshness](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-recall-freshness.toon)) (recorded late, declared release v2026.11.21)

### Other

- Prepare memory verification resets for bulk and full-document updates ([pm-memory-native-input-revision](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-native-input-revision.toon)) (recorded late, declared release v2026.11.21)
- Use the unbrained commit identity ([pm-memory-identity-unbrained](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/chores/pm-memory-identity-unbrained.toon)) (recorded late, declared release v2026.11.21)
- Adapt memory writer and import tests to pm-cli 2026.12.24 locks ([pm-memory-sdk-locks-1224](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/chores/pm-memory-sdk-locks-1224.toon))

## 2026.12.24 - 2026-12-24

### Fixed

- Speed up first import of many portable memories ([pm-memory-import-speed](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-import-speed.toon))

### Dependencies

- Bump the dependencies group across 1 directory with 3 updates ([#184](https://github.com/unbraind/pm-memory/pull/184))

## 2026.12.23 - 2026-12-23

### Added

- Preserve vector recall with exact lexical evidence ([pm-memory-semantic-recall-fusion](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-semantic-recall-fusion.toon))

### Fixed

- Update imported memories with a quarter less CPU time ([pm-memory-test-cost](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-test-cost.toon))
- Use all four cores of a hosted runner for the CI tests ([pm-memory-ci-test-concurrency](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-ci-test-concurrency.toon))
- Make the classifier test independent of the temporary folder ([pm-memory-release-tmp-path](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-release-tmp-path.toon))

### Other

- Enable post-stamp coverage matrix in the reusable daily release ([pm-memory-release-shards-pm-ops](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-release-shards-pm-ops.toon))
- Move the release caller to the newest pm-ops daily-release pin ([pm-memory-release-caller-contract](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-release-caller-contract.toon))

### Dependencies

- Bump the pm-toolchain group with 2 updates ([#193](https://github.com/unbraind/pm-memory/pull/193))

## 2026.12.22 - 2026-12-22

### Dependencies

- Bump the pm-toolchain group with 2 updates ([#188](https://github.com/unbraind/pm-memory/pull/188))
- Bump unbraind/pm-github/.github/workflows/pm-github-sync.yml ([#111](https://github.com/unbraind/pm-memory/pull/111))

## 2026.12.21 - 2026-12-21

### Closed

- Closed: Daily gated issue sync is failing ([pm-memory-github-f33c4a70a040-150](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-150.toon))

### Dependencies

- Bump the codeql-action group across 1 directory with 2 updates ([#171](https://github.com/unbraind/pm-memory/pull/171))
- Bump the pm-toolchain group with 2 updates ([#183](https://github.com/unbraind/pm-memory/pull/183))

## 2026.12.20 - 2026-12-20

No changes.

## 2026.12.16 - 2026-12-16

### Dependencies

- Bump the pm-toolchain group with 2 updates ([#178](https://github.com/unbraind/pm-memory/pull/178))

## 2026.12.15 - 2026-12-15

### Dependencies

- Bump unbraind/pm-ops/.github/workflows/daily-release.yml ([#172](https://github.com/unbraind/pm-memory/pull/172))
- Bump the pm-toolchain group across 1 directory with 2 updates ([#175](https://github.com/unbraind/pm-memory/pull/175))
- Bump the dependencies group with 2 updates ([#176](https://github.com/unbraind/pm-memory/pull/176))
- Bump @types/node ([#173](https://github.com/unbraind/pm-memory/pull/173))

## 2026.12.13 - 2026-12-13

### Security

- Clear the moderate glob advisories in the development dependency graph ([pm-memory-osen](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-osen.toon))

## 2026.12.12 - 2026-12-12

### Fixed

- Cover the short npm token fallback independently of the installed pm CLI ([pm-memory-5g84](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-5g84.toon))
- Toolchain bumps fail because the pm CLI peer floor must equal the locked version ([pm-memory-peer-floor-at-most-locked](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-peer-floor-at-most-locked.toon))
- Import reads a source by path after validating it, so a concurrent replacement can escape the directory or the size bound ([pm-memory-github-f33c4a70a040-65](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-65.toon))

### Dependencies

- Bump the pm-toolchain group across 1 directory with 3 updates ([#148](https://github.com/unbraind/pm-memory/pull/148))

## 2026.12.11 - 2026-12-11

No changes.

## 2026.12.10 - 2026-12-10

### Fixed

- Release check exceeds the per-file deadline in the full-depth portable model test ([pm-memory-release-model-deadline](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-release-model-deadline.toon))
- Follow-up to \#51: tag spread limit, refusal-message secret check and three test-precision findings ([pm-memory-github-f33c4a70a040-62](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-62.toon))
- README calls published pm-memory an unreleased package ([pm-memory-github-f33c4a70a040-71](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-71.toon))
- Unmet spec criteria: full-history privacy audit receipt ([pm-memory-github-f33c4a70a040-100](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-100.toon))
- Refusal audit accepts a throw that a try/catch inside the .catch callback swallows ([pm-memory-github-f33c4a70a040-138](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-138.toon))

### Closed

- Closed: Shared delivery PR \#15 is duplicated as importer identity and blocks gated sync ([pm-memory-github-f33c4a70a040-59](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-59.toon))
- Closed: Daily gated issue sync is failing ([pm-memory-github-f33c4a70a040-150](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-150.toon))

### Dependencies

- Bump the codeql-action group across 1 directory with 2 updates ([#110](https://github.com/unbraind/pm-memory/pull/110))
- Bump the dependencies group with 2 updates ([#146](https://github.com/unbraind/pm-memory/pull/146))
- Bump actions/setup-node from 7.1.0 to 7.2.0 ([#145](https://github.com/unbraind/pm-memory/pull/145))
- Bump unbraind/pm-ops/.github/workflows/daily-release.yml ([#144](https://github.com/unbraind/pm-memory/pull/144))

## 2026.12.5 - 2026-12-05

### Fixed

- Refusal audit precision: nested-function returns and thrown const selections in .catch callbacks ([pm-memory-github-f33c4a70a040-133](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-133.toon))
- Define a resource budget for portable import inventories ([pm-memory-import-inventory-budget](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-import-inventory-budget.toon))
- Refusal audit accepts a returned error in .catch callbacks as a typed rethrow ([pm-memory-refusal-audit-130](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-refusal-audit-130.toon))
- Bounded reader follow-ups ([pm-memory-bounded-reader-128](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-bounded-reader-128.toon))
- Avoid argument-list limits in recovery and file enumeration ([pm-memory-github-f33c4a70a040-117](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-117.toon))
- Import reads a source by path after validating it, so a concurrent replacement can escape the directory or the size bound ([pm-memory-github-f33c4a70a040-65](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-65.toon))
- Refuse credentials under quoted keys and nested JSON values through the SDK scanner instead of a local parser ([pm-memory-github-f33c4a70a040-58](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-58.toon))

### Closed

- Closed: Bind export comparisons and evidence reads to the filesystem entries they validate ([pm-memory-github-f33c4a70a040-115](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-115.toon))

### Dependencies

- Bump pm-changelog ([#126](https://github.com/unbraind/pm-memory/pull/126))

## 2026.12.4 - 2026-12-04

### Fixed

- Unify the non-JSON assignment fallback grammar for the privacy scanner (numeric descendants, reference suffix adjacency, split literals) ([pm-memory-github-f33c4a70a040-66](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-66.toon))

### Dependencies

- Bump the dependencies group across 1 directory with 2 updates ([#118](https://github.com/unbraind/pm-memory/pull/118))
- Bump cross-spawn from 7.0.6 to 7.1.2 ([#120](https://github.com/unbraind/pm-memory/pull/120))
- Bump the pm-toolchain group with 2 updates ([#119](https://github.com/unbraind/pm-memory/pull/119))
- Bump unbraind/pm-ops/.github/workflows/daily-release.yml from 2026.11.22 to 2026.11.24 ([#112](https://github.com/unbraind/pm-memory/pull/112))

## 2026.11.28 - 2026-11-28

### Fixed

- Restore local reference-suffix branch coverage on pm-cli 2026.11.27 ([pm-memory-reference-suffix-coverage](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-reference-suffix-coverage.toon))

### Other

- Keep published dependency updates in the generated changelog ([pm-memory-xgli](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/chores/pm-memory-xgli.toon))
- Adopt pm-cli 2026.11.27 host-aligned SDK behaviour ([pm-memory-sdk-host-alignment-1122](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/chores/pm-memory-sdk-host-alignment-1122.toon))

### Closed

- Closed: Flaky test: an orphaned slot claimer exits once its parent process is gone (Node 26) ([pm-memory-github-f33c4a70a040-98](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-98.toon))
- Closed: Release timeout retains an approval warning after CI was successfully approved ([pm-memory-github-f33c4a70a040-44](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-44.toon))

### Dependencies

- Bump unbraind/pm-ops/.github/workflows/daily-release.yml from 2026.11.19 to 2026.11.22 ([#102](https://github.com/unbraind/pm-memory/pull/102))
- Bump the codeql-action group with 2 updates ([#93](https://github.com/unbraind/pm-memory/pull/93))
- Bump unbraind/pm-ops/.github/workflows/daily-release.yml from 2026.11.14 to 2026.11.19 ([#95](https://github.com/unbraind/pm-memory/pull/95))
- Bump unbraind/pm-github/.github/workflows/pm-github-sync.yml from 2026.11.15 to 2026.11.18 ([#94](https://github.com/unbraind/pm-memory/pull/94))

## 2026.11.21 - 2026-11-21

### Added

- Recall durable memory by native task ID ([pm-memory-task-recall](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-task-recall.toon))

## 2026.11.14 - 2026-11-18

### Added

- Adopt public SDK transaction inspection and native hash preconditions ([pm-memory-sdk-transaction-reader](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-sdk-transaction-reader.toon))
- Delegate memory credential detection to SDK mutation secret scanner ([pm-memory-sdk-secret-scan](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-sdk-secret-scan.toon))

### Fixed

- Accept additive SDK secret rules without weakening memory privacy ([pm-memory-sdk-rule-1117](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-sdk-rule-1117.toon))

### Other

- Apply Fleet CI v2 and bound release-gate test lifecycles ([pm-memory-higm](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-higm.toon))

### Closed

- Closed: Release gate intermittently fails while removing a CLI fixture lock directory ([pm-memory-github-f33c4a70a040-75](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-75.toon))

### Dependencies

- Bump eslint ([#83](https://github.com/unbraind/pm-memory/pull/83))
- Bump @babel/eslint-parser ([#78](https://github.com/unbraind/pm-memory/pull/78))

## 2026.11.13 - 2026-11-13

### Fixed

- Refuse quoted JSON and YAML credential keys before persistence ([pm-memory-quoted-credential-keys](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-quoted-credential-keys.toon))
- Make portable preparation contention tests independent of writer wait timing ([pm-memory-preparation-boundary-barriers](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-preparation-boundary-barriers.toon))

### Closed

- Closed: Quoted JSON credential keys bypass the secret guard and survive export ([pm-memory-github-f33c4a70a040-52](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-github-f33c4a70a040-52.toon))

### Dependencies

- Bump jscpd ([#60](https://github.com/unbraind/pm-memory/pull/60))
- Bump the pm-toolchain group across 1 directory with 3 updates ([#57](https://github.com/unbraind/pm-memory/pull/57))
- Bump unbraind/pm-github/.github/workflows/pm-github-sync.yml ([#56](https://github.com/unbraind/pm-memory/pull/56))
- Bump the codeql-action group with 2 updates ([#55](https://github.com/unbraind/pm-memory/pull/55))

## 2026.11.7 - 2026-11-07

### Added

- Preserve guidance validity in portable harness round trips ([pm-memory-1363](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-1363.toon))

### Fixed

- Daily release never publishes: npm reads release-artifact/package.tgz as a GitHub repository ([pm-memory-ielg](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-ielg.toon))
- Refuse stale merge receipts after intervening memory edits ([pm-memory-c3gv](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-c3gv.toon))
- Pool-lane stop test assumes the failing batch wins the first worker slot ([pm-memory-x47g](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-x47g.toon))

### Other

- Migrate the November 4 toolchain and verification collision fixtures ([pm-memory-toolchain-1104](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/chores/pm-memory-toolchain-1104.toon))
- Address PR 48 rejection and caller-stop review findings ([pm-memory-review48](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-review48.toon))
- Run each property-suite release gate in its own CI job ([pm-memory-smuq](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-smuq.toon))

### Dependencies

- Bump the dependencies group across 1 directory with 2 updates ([#38](https://github.com/unbraind/pm-memory/pull/38))
- Bump the pm-toolchain group across 1 directory with 3 updates ([#35](https://github.com/unbraind/pm-memory/pull/35))

## 2026.11.2 - 2026-11-02

### Added

- SDK revision foundation and native verification ([pm-memory-native-revision-foundation](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-native-revision-foundation.toon))

### Dependencies

- Bump unbraind/pm-github/.github/workflows/pm-github-sync.yml ([#34](https://github.com/unbraind/pm-memory/pull/34))

## 2026.10.31 - 2026-10-31

### Dependencies

- Bump the pm-toolchain group with 3 updates ([#28](https://github.com/unbraind/pm-memory/pull/28))
- Bump @unbrained/pm-cli ([#27](https://github.com/unbraind/pm-memory/pull/27))

## 2026.10.28 - 2026-10-28

### Added

- Recall and index ([pm-memory-lc64](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-lc64.toon))
- Outcome-linked memory utility with source denominators ([pm-memory-kkxg](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-kkxg.toon))
- Time-bounded standing guidance with renewal evidence ([pm-memory-wvy5](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-wvy5.toon))
- Consent-scoped memory views ([pm-memory-x5nv](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-x5nv.toon))
- Remember and deduplicate ([pm-memory-ne0p](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-ne0p.toon))
- Import and export ([pm-memory-rt3s](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-rt3s.toon))
- Refuse private credentials ([pm-memory-6tl1](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-6tl1.toon))
- Consolidate memory ([pm-memory-bj84](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-bj84.toon))
- Verify checkable claims ([pm-memory-4tbo](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/features/pm-memory-4tbo.toon))

### Fixed

- Refuse stale merge receipts after intervening memory edits ([pm-memory-c3gv](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/issues/pm-memory-c3gv.toon))

### Other

- Release readiness behind PM_RELEASE_APPROVED ([pm-memory-release-gate](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/chores/pm-memory-release-gate.toon))
- Recover process-reused writers and fence expired memory leases ([pm-memory-sdk-lock-protocol](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-sdk-lock-protocol.toon))
- Reconcile stale in-progress tracker records (2026-10-23) ([pm-memory-reconcile-1023](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/chores/pm-memory-reconcile-1023.toon))

### Dependencies

- Bump the pm-toolchain group across 1 directory with 3 updates ([#25](https://github.com/unbraind/pm-memory/pull/25))
- Bump the pm-toolchain group across 1 directory with 3 updates ([#21](https://github.com/unbraind/pm-memory/pull/21))
- Bump jscpd ([#20](https://github.com/unbraind/pm-memory/pull/20))
- Bump unbraind/pm-github/.github/workflows/pm-github-sync.yml ([#18](https://github.com/unbraind/pm-memory/pull/18))
- Bump the codeql-action group with 2 updates ([#17](https://github.com/unbraind/pm-memory/pull/17))
- Bump the pm-toolchain group with 3 updates ([#11](https://github.com/unbraind/pm-memory/pull/11))
- Bump the codeql-action group with 2 updates ([#4](https://github.com/unbraind/pm-memory/pull/4))
- Bump the pm-toolchain group with 2 updates ([#9](https://github.com/unbraind/pm-memory/pull/9))
- Bump the pm-toolchain group across 1 directory with 2 updates ([#2](https://github.com/unbraind/pm-memory/pull/2))
- Bump eslint ([#3](https://github.com/unbraind/pm-memory/pull/3))

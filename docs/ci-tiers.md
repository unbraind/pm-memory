# Fleet CI v2

Required checks remain `test (22)`, `test (26)` and `codeql`. PR checks run on
GitHub-hosted Ubuntu, cancel superseded PR runs, and have 30-minute job limits.
The CI workflow runs on PRs and dispatch, with no push trigger. Docs/tracker-only
PRs retain npm installation, strict tracker health, identity/private-path checks, changelog consistency, package and attestation checks, and tooling contracts in both Node jobs. CodeQL is required by branch protection, so its PR/push triggers have
no path exclusions; skipping that workflow would block docs-only PRs.

| Check / contract | PR Node 22 | PR Node 26 | Docs/tracker-only | Deep Node 22/26 × npm/Bun |
| --- | --- | --- | --- | --- |
| npm ci / prepare merge drivers | yes | yes | both | all four |
| Strict pm health / required merge drivers | yes | yes | both | all four |
| Build and test suite | quick | quick via coverage | — | full |
| Commit identity / private-path policy | — | release gate | yes | release gate |
| Typecheck and lint | — | release gate | — | release gate |
| Duplication / docstring gates | — | release gate | — | release gate |
| Coverage: 100% statements, branches, functions, lines | — | quick, unchanged scope | — | full, unchanged scope |
| Production dependency audit | — | release gate | — | release gate |
| Pack dry-run / shipped file contracts | — | release gate | yes | release gate |
| Changelog consistency | — | release gate | both | release gate |
| Publish attestation verifier | — | release gate | yes | release gate |
| Packed npm/npx and Bun/bunx consumer acceptance | — | test:install via gate | — | test:install via gate |
| Bun package graph installation | — | smoke | — | Bun legs |
| CodeQL | separate required workflow | separate required workflow | still runs | main pushes / weekly schedule |

Deep checks have distinct names, `deep (22, npm)`, `deep (22, bun)`,
`deep (26, npm)` and `deep (26, bun)`. Each runs one complete release gate;
this restores Node 22 Bun in addition to the three legs on the previous main.
They run on main pushes, dispatch and daily at 00:53 UTC. The nominal 120-minute
window ends 30 minutes before release at 03:23 UTC; weekly CodeQL remains at
01:47 UTC on Monday. Each has a 120-minute
limit, `PM_TEST_DEPTH=full`, `PM_TEST_TIME_SCALE=3`, and cancellation per ref.
Runner routing uses the fleet's `PM_LOCAL_DEEP` expression: self-hosted `pm-local`
unless the controller sets the variable to `off`, then hosted Ubuntu. Busy local
slots queue. Repository variables and branch protection are unchanged.

`PM_TEST_DEPTH=quick` runs the same deterministic seed prefix at one tenth depth,
with a floor of 25 capped by the original count. The eight SDK model/ownership
suites run 50 rather than 500 completed sequences. Seeded forward-boundary schedules, source normalization/scalar
properties and randomized consolidation use the same rule. Full, unset and
unknown values retain full depth. The independent full seed manifest and its
missing/duplicate/changed-seed guards remain exhaustive in both tiers. Worker
receipts prove the selected complete prefix; seed formulas, batch sizes and
per-sequence assertions are unchanged. The aggregate round trip retains 220 × 4 KiB sources at full depth. Quick uses
25 × 32 KiB sources: both retain a policy manifest larger than 1 MiB and verify
all imported bodies through both real harnesses; the full tier retains the
original many-source cardinality contract. Other fixed input-size contracts remain complete. The quoted-scanner corpus
uses 52 of 512 enumerated seeds in quick mode, and packet-budget properties
use 30 of 300 generated sets. The scanner has a separately frozen prefix
digest verified against the unchanged full-corpus digest. Coverage thresholds
and source inventory never vary by depth.
An explicit invalid escaped-quote-tail regression covers the scanner branch
previously reached only by late enumerated cases, including refusal of a later
credential assignment after a malformed benign prefix.

The packed-documentation contract lives in `test/shipped-files.acceptance.ts`
and runs through `test:install`, keeping the Node 22 PR leg free of pack commands.

Packed acceptance already installs the captured archive with both npm and Bun,
then executes the installed host through npx and `bunx --bun --no-install` and
runs SDK/CLI round trips. It proves project installs and installed-bin execution;
it does not claim global or network-ephemeral bunx installation. The PR gate
retains this proof once and adds `bun install --no-save` as a package-graph smoke.

Unit tests, coverage and packed acceptance use two file slots after a
four-file hosted experiment increased contention. Model subprocesses retain the
existing shared slot budget (at most four across sibling files).

## Test lifecycle and slow hardware

Issue #75 failed while removing the diagnostic fixture's `.pm-cli/locks`.
The pinned CLI can spawn detached telemetry flushers. Diagnostic child commands
previously replaced the environment, losing Node test-context suppression;
other children deliberately cleared that context to run nested tests. Child
environments now explicitly disable telemetry and OTel while preserving coverage.
A controlled real-CLI spawn probe proves the isolated environment starts no
flusher and its unsuppressed positive control dispatches one. Owned native peer children are awaited through process/stdio closure before
fixture deletion, with bounded SIGKILL escalation; a controlled child creates
lock files during delayed shutdown to prove the root cannot be recreated. Fixture removal
retries transient directory races with a bounded retry budget and still throws
on persistent cleanup failure. Diagnostic assertions remain intact.

`PM_TEST_CONCURRENCY` sets how many test files run at the same time, in `npm test` and in the coverage gate.
The default of two suits a shared machine. CI uses four, the number of cores of a hosted runner.

Node's `--test-timeout` alone does not kill an idle file after its final passing
test. An unreferenced per-file watchdog thread now kills the file with failure if it stays
alive (including teardown or a blocked JavaScript event loop). Normal test files exit naturally; successful results
are never forced. The default watchdog is ten minutes in quick mode and thirty
minutes in full mode, multiplied by the slow-host scale; deep therefore permits
ninety minutes per file within its 120-minute job. Model workers load the same
watchdog. Regressions deliberately leave an interval alive or block the JavaScript loop
after a passing test and require nonzero exit. `PM_TEST_FILE_TIMEOUT_MS` is an explicit diagnostic
override used by that controlled fixture. Finite seeded corpora terminate by operation budgets; their old machine-speed
timeouts are replaced by the file watchdog.
Privacy scanner and dead-owner recovery latency bounds, child deadlines and
worker startup waits scale with positive `PM_TEST_TIME_SCALE` (default one).

The canceled hosted run 43616440465 still had coverage/model child processes
when canceled; its last emitted result was test 346, not a final suite summary.
Logs alone do not establish that this run had finished all tests or identify an
idle handle. The watchdog prevents an unbounded wait either way. Do not confuse
that observation with the separately demonstrated detached telemetry writer.

## Node 22 context lifetime

Each Store previously allocated two AsyncLocalStorage engines. Node 22 keeps
an enabled engine registered until it is disabled, making asynchronous work
progressively more expensive as API calls create more Stores. Store now uses
one shared engine with separate symbol keys and immutable scope maps for each
instance and binding. Nested work restores its parent scope; detached callbacks
retain their original released lease and still fail publication. Disabling all
contexts at write exit would lose that refusal, so contexts are preserved.

The regression measures bounded engine count across repeated writers and
verifies nested Stores keep separate leases/fences. Replaying prior source
produces 52 engines after 26 writers instead of the warmed two. A controlled
Node 22 model batch previously exceeded a 240-second diagnostic limit and now
passes in 65.39 seconds on the same shared host. The SDK lease fixture also
uses an absolute watchdog module URL when forking into a different working
directory and awaits the owned child's close before cleanup.

This lifetime requirement is documented in
[Node's AsyncLocalStorage reference](https://nodejs.org/download/release/v22.15.0/docs/api/async_context.html#asynclocalstoragedisable).

## Measurements

Baseline successful main run [43627397337](https://github.com/unbraind/pm-memory/actions/runs/43627397337)
spent 182m51s in the Node 22 npm gate, 56m33s in Node 26 npm, and 41m08s in
Node 26 Bun. Node 26's slowest measured tests were the 500-sequence model
(1302.75s), forward-only update boundary sweep (544.59s), owned-state sequences
(441.94s), 220-source round trip (395.36s), and grammar law (365.66s).
The baseline full coverage suite itself took 53m28.84s (893 tests), already
beyond the roughly 45-minute local full-depth budget. These are gate-step/test
durations, separate from queue-inclusive PR job time.
Local and hosted measurements for this change are recorded in the linked Task
and PR after validation.

Workflow timeout and cancellation semantics follow the
[GitHub Actions workflow syntax reference](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax).

Tracking: [pm-memory-higm](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-higm.toon),
companion `pm-cli-website-dyhg`.

Documentation and tracker changes retain identity/private-path validation, package dry-run, publish attestation and tooling documentation contracts. Executable tracker scripts select code CI.

## Review round E

PRRT_kwDOVPw2oc63t_LY, PRRT_kwDOVPw2oc63t_LZ and PRRT_kwDOVPw2oc63t_Ld are valid. Raise the recorded targeted check timeout to 600 seconds; share Bash prerequisite detection with CI enforcement; use the npm JavaScript entrypoint on Windows with discrete arguments in packed acceptance. Tooling validation caught duplicated Bash checks; extracting the shared prerequisite helper restored zero duplication. Targeted docs, routing, npm launcher, packed-file and identity checks passed.

The cheap tier excludes only inert tracker record formats; executable tracker changes keep product gates. `test/ci-routing.test.ts` executes each detector with inert and executable tracker paths. Product deadlines, full-depth cases and coverage thresholds are unchanged.

## Full-depth daily release

The SHA-pinned pm-ops workflow runs the complete npm and Bun release gates in
series on the stamped release tree. This also covers both packed-consumer
acceptance runs and all four 100% coverage thresholds for each package-manager
lane. The PR and deep workflows retain their existing budgets. Hourly runs
reconcile durable intent, and tag continuations use prior verified evidence.

Run 51053619124 spent 124m52s in release checks, including 59m37s and 59m30s
in the two 1,123-test coverage runs. The TAP durations below are per-test
elapsed seconds, inclusive of child and filesystem time. They rank by the
slower of the two observations. [Release run](https://github.com/unbraind/pm-memory/actions/runs/51053619124).

| File under `test/` and full-depth case | npm (s) | Bun (s) |
| --- | ---: | ---: |
| `import-state.test.ts`, owned-field add/change/remove, 500 sequences × 3 steps | 466.17 | 468.78 |
| `portable-grammar-law.test.ts`, current grammar, 500 | 356.26 | 301.06 |
| `sdk-review-r8.test.ts`, 220 × 4 KiB sources, two harnesses | 319.07 | 314.83 |
| `portable-fidelity.test.ts`, legacy fidelity, 500 | 261.34 | 269.68 |
| `portable-laws.test.ts`, ownership identity, 500 | 243.14 | 246.02 |
| `portable-forward-bootstrap.test.ts`, bootstrap, 31 | 224.52 | 213.65 |
| `portable-forward-peer-create.test.ts`, native peer creates, 248 | 135.79 | 213.24 |
| `portable-laws.test.ts`, foreign ownership, 500 | 118.60 | 189.64 |
| `portable-document-law.test.ts`, document law, 500 | 180.29 | 177.95 |
| `portable-model-17.test.ts`, replay indices 425–449, 25 | 163.88 | 122.61 |

| Other depth-selected test | Full count | npm (s) | Bun (s) |
| --- | ---: | ---: | ---: |
| `portable-laws.test.ts`, ownership locality | 500 | 131.91 | 129.21 |
| `portable-model-00.test.ts` through `portable-model-19.test.ts`, replay | 25 each | 81.50–163.88 | 93.16–147.72 |
| `portable-forward-peer-update.test.ts`, native peer updates | 208 | 118.59 | 144.91 |
| `portable-forward-peer-linked.test.ts`, native peer linked creates | 34 | 78.16 | 46.86 |
| `portable-forward-crash-create.test.ts`, crashes at create boundaries | 60 | 28.32 | 32.70 |
| `portable-forward-crash-update.test.ts`, crashes at update boundaries | 52 | 33.50 | 32.45 |
| `portable-forward-crash-linked.test.ts`, crashes at linked boundaries | 34 | 33.16 | 21.60 |
| `portable-forward-recovery.test.ts`, recovery with peer edits | 48 | 105.55 | 32.47 |
| `memory.test.ts`, random UTF-8 budget sets | 300 | 2.86 | 2.76 |
| `review-r9.test.ts`, randomized consolidation | 500 | 0.90 | 0.95 |
| `source-safety.test.ts`, path normalization | 2,000 | 0.01 | 0.01 |
| `source-safety.test.ts`, scalar adaptations | 1,000 | 0.11 | 0.11 |
| `sdk-review-r8.test.ts`, quoted scanner corpus | 512 seeds (2,318 entries) | 0.33 | 0.35 |

The model files collectively verify 22,933 SDK-read steps. The fixed plan and
seed ledger checks verify completeness at both depths.
`ci-lifecycle.test.ts` checks the depth selector itself with fixed assertions.

The long model, fidelity, law and owned-state cases already call the SDK inside
batch workers. They combine JavaScript work with tracker copies, reads,
transactions and coverage writes. The aggregate inventory case performs its SDK
imports and exports in one process. The forward peer cases also wait for a real
separate writer at transaction boundaries. The logs do not break those times
down by CPU, worker startup, lock waits or disk. A separate local quick sample
of one five-sequence model batch took 95.33s elapsed, with 42.18s user CPU and
11.21s system CPU. The shared-host sample shows substantial CPU and off-CPU
time, without attributing the latter to a specific cause. Prepared schema and several
fixture corpora are already shared within each pool. Model workers intentionally
bound the SDK and coverage lifetime, and the forward tests need their separate
process and lock semantics. The gate builds more than once, but its non-coverage
work accounts for about six minutes across both lanes.

### Prepared-tree matrix interface

The release caller pins pm-ops v2026.12.23 and sets `coverage-shards: 8`. Its
`verify-script` is `release:check:remaining`, which runs every release gate
except coverage. The standalone `release:check` stays complete. The paragraphs
below record the interface this repository asked for before pm-ops shipped it.

The existing caller remains in force. pm-ops v2026.12.22 requires one reusable
call job with no extra job keys such as `needs`. In addition, caller jobs on
`github.sha` would miss the stamped `package.json`, lockfile,
`manifest.json`, extension version constants, generated `CHANGELOG.md` and
the release candidate stamp, as well as a build from these prepared inputs.

A future pm-ops opt-in can pass a candidate Git bundle from preparation to a
matrix after `should_release` is true, within the reusable workflow's existing
daily-release concurrency group. A shard-count input can select eight indices
(0 through 7) for each package manager. Use the same tagged history, Node
version, checkout path and prepared tree. Use the existing install, lifecycle and build policy
on each candidate checkout. Restore the tracked merge-driver fence after
installation as the current workflow does before packing.

```sh
npm run coverage:collect -- npm "$RUNNER_TEMP/coverage-shards" 8 "$SHARD_INDEX"
bun run coverage:collect bun "$RUNNER_TEMP/coverage-shards" 8 "$SHARD_INDEX"
```

Each job uses the matching command. The collector uses full depth regardless
of ambient depth. It assigns each sorted test-file index modulo eight, retaining
the existing model files' sequence-index ranges and every receipt check inside
each file. Each successful job uploads its lane/index directory with the raw
V8 data and receipt together. In the corresponding join job, reassemble the
eight directories under the matching lane and run its report command.

```sh
npm run coverage:report -- npm "$RUNNER_TEMP/coverage-shards" 8
bun run coverage:report bun "$RUNNER_TEMP/coverage-shards" 8
```

Require successful matrix jobs and both successful reports before the request.
The collector records the test files and raw file inventory only after a green
run. The report verifies every receipt against the independently derived plan,
candidate tree, Node version, checkout path and lane, then joins raw V8 data
through the existing inventory and four thresholds. The workflow must bind
artifacts to the current run attempt, verify the prepared tree at each handoff,
and retain the non-coverage parts of both release gates and exact-byte packing.
A moved-base or date restart needs a new prepared tree and fresh checks.
Hourly reconciliation, retirement, no-release decisions and tag continuations
must never start the matrix.

The proposed critical path is an estimate, pending a hosted run. Assigning the
published top-level TAP durations to eight shards puts 20.6 minutes of mapped
test time on the heaviest shard. Charging it all ten minutes of unmatched
test durations and assuming two file slots gives roughly 24 minutes with a
worst-case single-file tail. Adding about 11 minutes of observed setup,
non-coverage checks and request scheduling gives about 35 minutes before new
artifact overhead. Summing the test durations serially within that shard gives
about 42 minutes on the same baseline. Runner contention, artifact transfer
and queue time still need to be measured with the matrix enabled.

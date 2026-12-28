# pm-memory

Agents manage their own memory. Project management is context management: facts, feedback, standing preferences and references belong in shared, typed pm items instead of isolated harness files. A Knowledge item written by one agent is available through the same tracker to people, other agents, pm-web, MCP and pm-gpt. This package uses the pm SDK; a host must load the extension to expose its commands. Hosted deployment is outside this package's acceptance evidence.

`pm-memory` is published on npm. On December 8, 2026, the registry's
`latest` tag pointed to [version 2026.12.5](https://www.npmjs.com/package/pm-memory/v/2026.12.5).

## Install and activate

Use the `@unbrained/pm-cli` host SDK `>=2026.12.3 <2027` and Node.js `>=22.18.0`.
Run activation commands from an initialized pm project (`pm init`).
With a compatible host already installed, activate directly from the registry:

```sh
pm package install npm:pm-memory
pm memory --help
```

To install both packages as local dependencies, then activate the extension,
choose npm or Bun:

```sh
npm install "@unbrained/pm-cli@>=2026.12.3 <2027" pm-memory
npx --no-install pm package install ./node_modules/pm-memory

bun add "@unbrained/pm-cli@>=2026.12.3 <2027" pm-memory
bunx --bun --no-install pm package install ./node_modules/pm-memory
```

To run the host without adding it as a project dependency, use npx or bunx:

```sh
npx --package "@unbrained/pm-cli@>=2026.12.3 <2027" pm package install npm:pm-memory
bunx --bun --package "@unbrained/pm-cli@>=2026.12.3 <2027" pm package install npm:pm-memory
```

`pm-memory` exports an SDK and has no standalone executable. Run npx or bunx
against the pm host. Installing the npm package alone does not activate it.

For a nested project, set `PM_PATH` explicitly to its own `.agents/pm` directory.
SDK calls require an explicit initialized tracker directory and never discover an
ancestor. Raising either bound of the peer range requires reviewing the SDK
detector inventory and passing the compatibility fixtures.

## Consent-scoped recall views

Use `memory grant`, `view`, `withdraw` and `manifest` when recall requires explicit
source consent for a declared purpose. The caller must be authorized to grant
consent for that source. Purpose identifiers are opaque lowercase identifiers,
1–64 letters, digits or hyphens; avoid personal names or source text in them.
Every source starts unauthorized for views, including existing memories.

```bash
pm memory remember "Run both release gates" --kind project --slug release-policy
pm memory grant release-policy --purpose release-review --fields title,body
pm memory view release --purpose release-review --fields title --budget 800
pm memory withdraw release-policy --purpose release-review
pm memory manifest <packet>
```

`grant` authorizes the current semantic revision and source provenance for one
purpose. `view` requires an explicit subset of `title,description,body,why,how`;
missing consent, withdrawn consent, changed source content, insufficient fields
and noncurrent standing guidance exclude the source. It ranks using only the
requested content fields, and emits complete selected fields within the entire
JSON/TOON token budget. A large highest-ranked row can leave the packet empty;
request fewer fields or increase the budget. `excluded` counts ineligible active
sources; `omitted` counts eligible sources that did not fit. No embeddings or
external providers are invoked on this path.

The SDK exports `grantConsent`, `createView`, `withdrawConsent`, `inspectView`,
`ViewOptions`, `ViewPacket`, `ViewManifest`, `ViewField` and `ConsentLedger`.
See [the typed lifecycle example](examples/consent-scoped-views.ts) and
[public-copy validation helper](examples/validate-consent.ts). All operations
reuse the complete native SDK read, schema, mutation/history and shared writer
lock boundaries. Refusals are `MemoryError` instances with `code` and `remedy`;
the CLI emits the same safe remedy and exits 2 for invalid consent or manifests.
The normal host selects compact TOON or `--json`; `estimated_tokens` includes
both the minimized rows and the full manifest in either format.

Each nonempty packet records text-free lineage on its source items: random
packet ID, purpose ID, consent revision and disclosed field names. The returned
manifest also names native source IDs. It retains no source title, slug, query,
excerpt or original bytes. Withdrawal returns affected packet IDs; `manifest`
reports affected source IDs after withdrawal, regrant, source edits or archive.
Old outputs remain affected after a regrant. Empty packets have a portable empty
manifest but no retained source record, so `manifest` refuses them. Keep portable
manifests for reconciliation if sources are later deleted; hard deletion also
removes their local lineage. Previously delivered content cannot be recalled
from a consumer: consumers must discard affected outputs when consent changes.

Once a source has consent metadata, ordinary `recall` (lexical or semantic) and
`index` exclude it, even after withdrawal or malformed metadata. Native `get`
and tracker reads remain administrative access to the retained source; consent
withdrawal does not erase the source or its append-only history. Portable export
refuses active consent-managed sources because harness formats cannot preserve
the policy. Consolidation refuses merges involving them, preserving identities
and preventing text from moving into an unscoped source. Existing input privacy
checks still apply independently. This feature authorizes long-term-memory
recall; pm-brief continues to own disclosure rendering.

### Without git

Consent grants, minimized views, withdrawals and manifest inspection work in a
plain initialized tracker without Git or a Git executable on `PATH`. These
operations need no repository. Repository-related workflows in the pm host,
such as GitHub synchronization, still need their own Git prerequisites.

## Commands

Every command returns native host TOON by default and accepts `--json`. Expected refusals include a typed category and a remedy. Source export writes files and returns a small receipt.

| Command | Example | Result |
| --- | --- | --- |
| remember | `pm memory remember "Run the build before review" --kind project --slug build --why "Catch regressions" --how "Run npm test" --pin` | Create Knowledge or revise an exact slug |
| recall | `pm memory recall "release workflow" --budget 800 --kind project` | Compact ranked rows, then excerpts; counts emitted memories |
| recall-task | `pm memory recall-task pm-memory-higm --for resume` | Read-only task-ranked rows with complete guidance fields and omission counts |
| observe | `pm memory observe build --recall <receipt> --task task-id --feedback helpful --outcome improved --attribution isolated --evidence "Same gate and fixture; fewer failures"` | Immutable explicit feedback linked to recalled content and a native task |
| utility | `pm memory utility build` | Compact lifetime/current-content counts, including excluded evidence |
| get | `pm memory get build` | Full selected memory, including its complete body |
| index | `pm memory index --budget 1500` | MEMORY.md-style markdown in `text`, ending with an omission receipt |
| import | `pm memory import ./memory-copy --from claude-code` | Idempotent import; native links from `[[slug]]` |
| export | `pm memory export ./memory-output --to claude-code` | Exact imported bytes or generated portable files |
| privacy-audit | `pm memory privacy-audit . --json` | Reviewed revision, ref tips, object and check counts, disposition |
| verify | `pm memory verify --slug build --root .` | Evidence verdict, timestamp and failing claims |
| consolidate | `pm memory consolidate` | Read-only duplicate, supersession and archive proposals |

`remember` requires `--kind user|feedback|project|reference`. Omit `--slug` for a stable content-derived key. An exact slug updates the same item and appends native history. Use `--update build` to require that the key already exists. Near duplicates at or above 0.82 normalized title-plus-body token Jaccard similarity refuse with the existing key and two remedies: `--update <slug>` or `--force-new --slug <distinct-key>`. `--why`, `--how`, `--pin` and repeatable `--link` add retrieval context and relationships. SDK clients may also supply tags.

The privacy gate examines facts, rationale, application instructions, tags and imported source bytes before mutations. It refuses recognizable API/token prefixes, JWTs, private keys, password/key/secret assignments, authenticated URLs and credential-shaped token assignments. Complete values are checked by both the SDK scanner and the local compound-key policy. Credential names apply to nested object and array values, including numbers in single-quoted configuration text. Literal fragments adjacent to a reference count together. Local variable-reference exemptions never suppress an SDK credential finding; short plain `token:` accounting prose remains accepted. Whole-value resource limits refuse oversized or excessively costly input instead of inspecting a window (see [the credential contract](docs/sdk-adoption.md#credential-policy)). Emails require explicit `--allow-email`, also supported by import. Import reports every offending relative file, whole-document location and matched class before writing anything; edit the listed files or permit email explicitly. This heuristic is an input guard, not a proof that arbitrary prose contains no private information. Do not store credentials in memory.

The SDK scanner checks quoted keys, nested JSON objects and arrays, escaped JSON strings and numeric descendants. Credential refusals give the rule ID and the containing field path. The SDK's nested locations can contain original property names. [SDK numeric support](https://github.com/unbraind/pm-cli/issues/1802), [value-free nested paths](https://github.com/unbraind/pm-cli/issues/1816).

Recall defaults to 800 estimated tokens; index defaults to 1500. The entire packet, including the estimated-token field and omission receipt, is measured in both pretty JSON and native TOON with the host's UTF-8 byte estimator. An impossibly small budget refuses before counter writes. Recall packs compact rows first (slug, kind, pinned, description, score), in rank order; it then spends spare space on query-centered excerpts. A top result is never replaced by a smaller lower-ranked result. At 200 tokens a maximum-length slug retains its top row with the recall receipt; smaller budgets may refuse. Truncated excerpts carry an explicit marker pointing to `pm memory get <slug>`. Index entries may be omitted when oversized. All truncation is Unicode-safe. An index orders pinned guidance first, then kind, then recency.

### Recall by work item

Pass the full native work item ID when you already know which item to resume.
The `resume` intent defaults to `450` estimated tokens across JSON and TOON.
It reads one certified tracker corpus and ranks eligible Knowledge linked in
either direction. With no eligible links, it uses lexical matches against the
item title and description and ignores common English connective words. The
`basis` field reports which path was used. Archived, stale, consent-managed,
and noncurrent guidance is excluded.

The projection returns each selected memory's slug, complete body and any
authored `why` and `how` fields. If a row does not fit, the packet preserves
the ranked prefix. Check `output_fit.omitted_count` and increase
`--token-budget` to restore omitted rows. If the receipt itself cannot fit,
the CLI returns a typed budget refusal. SDK callers receive the native
`OutputEnvelopeFitError` with the measured minimum. Task recall makes no
embeddings call and records no utility exposure. Use `memory recall` when
you need a receipt for `memory observe`.

```ts
import { recallTask } from 'pm-memory';

const packet = await recallTask('pm-memory-higm', {
  workspace: '.agents/pm',
  intent: 'resume',
  tokenBudget: 450,
});
```

#### Measured public example

On pm core 2026.11.18, a scratch copy of the public pm-memory tracker at
`962af3e` was seeded with two facts from its public CI lifecycle task and
four unrelated synthetic memories. The commands and all writes ran in that
copy. [Public tracker item](https://github.com/unbraind/pm-memory/blob/main/.agents/pm/tasks/pm-memory-higm.toon)

To reproduce the measurement, activate the extension in a scratch copy and
seed the same rows.

```sh
pm memory remember 'Keep the required Node 22 and Node 26 test jobs alongside CodeQL.' --kind project --slug required-ci-jobs --link pm-memory-higm
pm memory remember 'Keep exhaustive property seeds in the scheduled and main deep gates.' --kind project --slug deep-gate-seeds --link pm-memory-higm
pm memory remember 'Release approval uses the repository release variable.' --kind project --slug release-approval
pm memory remember 'The install gate exercises npm and Bun consumers.' --kind project --slug install-consumers
pm memory remember 'The lexical model is the default for memory recall.' --kind project --slug lexical-default
pm memory remember 'CI release jobs upload benchmark reports for later inspection.' --kind project --slug benchmark-archive
```

```sh
pm get pm-memory-higm --fields title,description
pm memory recall 'Fleet CI release test gates' --budget 450
pm memory recall-task pm-memory-higm --for resume --token-budget 450
```

Both paths supplied the same two complete actionable facts. The projected
item read cost 134 TOON tokens and free-form recall cost 276. Task recall
cost 115, saving **295 estimated tokens (72%)**. Using only the title for the
item read cost 307 tokens in total, so task recall still saved **192 (63%)**.
In JSON, the projected item read and free-form recall took 615 tokens and
task recall took 182, saving 433 (70%). These estimates use the pm SDK's
`ceil(UTF-8 stdout bytes / 4)` rule for each response. Project orientation is
outside those totals. The same unseeded tracker took 692 TOON tokens for
`pm context --for orient` and 552 with `--token-budget 700`.

#### Check freshness and settle a conflict

Use `pm memory recall-task <task-id> --for resume-evidence` to include stale
guidance and see the freshness of each returned row. The default `resume`
projection retains its original shape and ranking. Both intents use a 450-token
ceiling and keep the same consent, archive and validity-window filters.

Each evidence row has a `freshness` verdict and a `source_id` and `field`
for a projected `pm get` read. A recorded supersession marks the older row
`superseded` and points to the item holding the edge. An explicit stale
verification yields `stale`. A verified timestamp covering the current content
revision yields `fresh`. Missing or older verification yields `unverified`.
Guarded bulk rollback can recover freshness when the native history shows the
verification covered the restored guidance and there were no intervening
guidance or verification edits outside the checkpoint.
For legacy rows without a content revision timestamp, recall checks the native
`updated_at` field. Freshness describes the available verification evidence,
whose scope is the claims that `pm memory verify` can check.

A conflict lists the two slugs and one native `item_id` and `field`. Read that
pair with `pm get <item-id> --fields <field>`. A recorded supersession points
to `dependencies`. For explicit opposing guidance where one claim has been
refuted, the pointer leads to its persisted `memory_reason` when native history
binds that reason to the current guidance. Opposing guidance without one
authoritative pointer produces a `conflict_sources` omission
receipt. If a competing row and its conflict cannot fit, the packet reports
`matching_memories` and a larger `--token-budget` can restore them.

The measured example used a scratch copy of the public pm-memory tracker and
two synthetic facts linked to `pm-memory-higm`: “Always run the release smoke
tests” and “Never run the release smoke tests.” The newer item recorded a
`supersedes` edge to the older one. Using the SDK's UTF-8 byte estimate:

| Path | TOON tokens |
| --- | ---: |
| `--for resume` plus `pm get <id> --fields status,updated_at,dependencies` for both candidates | 100 + 69 + 93 = 262 |
| `--for resume-evidence` plus `pm get <item-id> --fields dependencies` for the named source | 155 + 78 = 233 |

The evidence path saved **29 tokens (11%)** and one source read. With both
candidate IDs already known and the baseline reads narrowed to `dependencies`,
the baseline also cost 233 tokens.

#### Federated task recall

Federated recall uses the `resume` intent. Repeat `--tracker` with the directories
that contain each tracker's `settings.json`. A bare path uses the positional task ID. Use
`TASK_ID=PATH` to resolve a different native task in a particular tracker.
Paths are relative to the working directory. Prefix a relative path
containing an equals sign with `./` to pass it as a bare path.

Use `--share-tracker` with the same tracker directory and optional task ID to
approve that source for the invocation. Paths match by their resolved directory,
so selecting the same directory through multiple paths is rejected. With any
selectors present, only those trackers participate.
Select the current tracker explicitly when its memories are needed. The
command opens only approved sources, uses certified SDK reads with extensions
disabled, and leaves native items and history intact. Consent-managed memories
remain available through the purpose-limited `memory view` workflow. Federation
withholds them and rows that fail the memory privacy check before ranking.

Each memory row carries its `tracker` path. Every selected tracker has a
receipt in `sources`, in the order requested.

| Status | Meaning |
| --- | --- |
| `included` | Read succeeded. The receipt counts included and omitted rows and any active, current memories withheld by policy. A task with no matching memories can have zero counts. |
| `omitted` | Read succeeded and the shared budget withheld all matching rows from this tracker. |
| `unavailable` | The tracker could not be read or had an unsupported version, or the selected native task was missing. The receipt gives a machine-readable reason. |
| `ineligible` | Sharing was unapproved, or policy withheld memories and there were no eligible matches in that tracker. |

The default 450-token budget covers every source receipt, complete rows and
SDK accounting in both supported formats. The fitter considers sources in
selection order and uses the local rank within each source. A row that cannot
fit can be skipped so a smaller row can fit. Check each source's `omitted`
count and the packet's `output_fit.omitted_count` before increasing the
budget. If the receipts alone exceed the ceiling, the command returns a budget
error. The SDK equivalent is `recallTaskFederated(id, { sources, tokenBudget })`
with `{ tracker, taskId?, allowSharing? }` entries.

##### Two-tracker measurement

Using pm core 2026.11.14, copy the public trackers at the linked commits into
sibling directories called `memory` and `context`. Point `PM_PATH` at each
copy to activate pm-memory and seed the linked CI guidance. Run the example
from their parent directory. [pm-memory at 1423ca6](https://github.com/unbraind/pm-memory/blob/1423ca6647906ed0bc8a3737d31a5656bba576a2/.agents/pm/tasks/pm-memory-higm.toon) · [pm-context at 41f3acc](https://github.com/unbraind/pm-context/blob/41f3acce5fbec0bd1c34f9922cd46b2a5c56051b/.agents/pm/tasks/pm-context-ci-v2.toon)

```sh
PM_PATH=memory pm memory remember 'Keep the required Node 22 and Node 26 test jobs alongside CodeQL.' --kind project --slug required-ci-jobs --link pm-memory-higm
PM_PATH=context pm memory remember 'Keep exhaustive npm and Bun validation on main and in the nightly deep gate.' --kind project --slug deep-consumer-gates --link pm-context-ci-v2

PM_PATH=memory pm memory recall-task pm-memory-higm --for resume
PM_PATH=context pm context --for orient --token-budget 700
PM_PATH=context pm memory recall-task pm-context-ci-v2 --for resume

PM_PATH=memory pm memory recall-task pm-memory-higm --for resume \
  --tracker memory --share-tracker memory \
  --tracker pm-context-ci-v2=context --share-tracker pm-context-ci-v2=context
```

Both paths returned the same two complete actionable rows. The baseline
includes the two recalls and one additional orientation after switching from
the first tracker to the second. Counts use the SDK estimator
`ceil(UTF-8 stdout bytes / 4)` per command, with a 700-token orientation
ceiling in TOON and 1200 in JSON.

| Format | First recall | Second recall | Second orientation | Baseline | Federated | Saved |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| TOON | 93 | 97 | 552 | 742 | 161 | **581 (78.3%)** |
| JSON | 147 | 151 | 951 | 1249 | 294 | **955 (76.5%)** |

The single-tracker TOON and JSON outputs both matched the pre-federation
implementation byte for byte on these two tasks.

Import supports `--from claude-code|agents-md|cursor`, directories or individual regular UTF-8 files. Claude Code frontmatter recognizes `name`, `description`, `metadata.type` and legacy top-level `type`; optional `**Why:**` and `**How to apply:**` lines become fields. Unknown memory kinds and malformed YAML refuse. Plain unquoted `name`/`description` values containing a colon are accepted without altering their original bytes. A valid frontmatter `name` is the canonical kebab-case key. The original file stem remains a link alias; canonical names take precedence, and ambiguous aliases stay unresolved. Frontmatter descriptions populate the native description field and participate in ranking and compact recall. Claude Code MEMORY.md indexes are retained as export artifacts and excluded from retrieval. Import deliberately retains source duplicates for review instead of discarding source files. Re-importing unchanged bytes and links performs no durable writes. Source revisions preserve native lifecycle, utility and other native-only metadata, including archived status. Content changes clear prior verification evidence and reset the verdict to `unknown` in the same native mutation. Independently revised items refuse source replacement.

Export supports `--to claude-code|agents-md`. Unchanged imported facts of the same harness whose wiki references still resolve retain byte-identical content, frontmatter, BOM, line endings, ordering and final newline. Recall and verification metadata do not invalidate that preservation. If an index, body or wiki reference would need regeneration, export uses the policy format and raw SDK bodies instead. This prevents generated projections from becoming native edits on re-import. A complete current legacy index and all unchanged files retain their original bytes. Omitted references are reported without granting deletion authority. Destination symlinks, user-owned ancestor symlinks, unsafe relative names and conflicting destination files refuse; POSIX root-owned system links are allowed in ancestors; identical existing files are accepted. Use a dedicated empty output directory. Export plans before creating directories, writes to a sibling temporary directory, then publishes with one rename. Failed staging is removed. The destination must be absent, empty or already contain identical output. Export creates missing destination parents after preflight.

Verification extracts delimited paths, `fn()` calls, `--flags`, exact `package@version` claims and HTTP(S) URLs. Repeat `--root` to search multiple trees, including nested Git repositories: `pm memory verify --root . --root ../shared`. The bounded inventory includes hidden files and ignores Git ignore rules while excluding node_modules, .git, dist and coverage at every depth. Tracker file names remain resolvable for explicit path-existence claims; tracker contents never count as symbol or flag evidence. A bare basename, or a relative path whose suffix matches an indexed path, resolves under a root. A requested relative path that is missing stays unknown when only a different path shares its basename (`basename found elsewhere: <relative match>`); that match does not verify it. Known runtime globals are skipped. Absolute paths outside home, unmatched home references, excluded-tree and escaping paths remain unknown, as do symlink escapes. Home-relative and home-absolute paths can resolve when their portable suffix matches an indexed path under a declared root. Flags check the SDK command registry and source text; a flag absent from both has unknown context and is never stale. Absent symbols are stale only with explicit source-file context. Every stale claim includes an absence reason with the path or number of files searched. A bounded search failure remains unknown or refuses rather than claiming absence.

`--network` enables `npm view` version checks and URL HEAD checks. Without it, network claims remain unknown. One confidently absent claim makes a memory stale; all claims must verify for a verified verdict; no claims or incomplete evidence yields unknown. Textual presence does not establish runtime correctness. Network outages and denied endpoints remain unknown. Verification reports changed or archived snapshots in `skipped` without overwriting their verdicts.

Consolidation changes nothing without `--apply`. Applied duplicate merges retain old content in the surviving item, link the originals and cancel the duplicate with a reason. Supersession recognizes overlapping headings/slug tokens with explicit opposite guidance (`enable/disable`, `always/never`, `required/forbidden`); it normalizes toggle negations and requires exclusive opposing signals with matching subjects. Always/never requires the same remaining guidance. It adds a native `supersedes` edge and a comment. It is a lexical proposal, so review the dry run before applying. Archive proposals require stale status with a persisted confident reason, zero recalls, no pin, and `memory_changed_at` content age of at least 30 days. Use `--min-age-days 60` to change the threshold. Recall and verify leave content age unchanged. Legacy memories fall back to creation time. Merge targets remain active; durable merge receipts let retries finish without appending content twice. An intervening native edit causes a conflict even when its content returns to the old value. Older pending receipts without revision proofs require reconciliation or clearing of the reported `memory_merge` field through an audited update before retrying. Original items remain readable and exportable, with their history retained.

### Filesystem safety

Import, export comparison and verification read bounded bytes from the same
regular-file handle they validate. They check the file and observed directory
identities after traversal. Verification rechecks the searched files before writing
verdicts. A detected replacement leaves imported items, verification verdicts
and existing export files intact.

Directory imports require verified Linux procfs directory descriptors. On other
hosts, import individual regular files or use a capable host to restore a complete
policy inventory.

Windows does not expose POSIX inode numbers or `O_NOFOLLOW`. pm-memory uses the
device and file index exposed by Node when available, with creation time as a
fallback for filesystems that provide no file index. File size and modification
and change times also have to agree. Metadata with limited precision can miss a
replacement with matching values. Export and verification directory checks use pathname observations
before and after enumeration, so a change restored between checks can go
undetected. Use directories that other processes cannot modify while running
these operations.

## Outcome-linked utility

Recall now returns a `recall` receipt, counted within its token budget. Each emitted memory retains that receipt, its content hash and exposure time in native audited metadata. Counter-only legacy recalls remain visible as `legacy_exposures`; they cannot receive retrospective feedback without a receipt. Receipts are not proof that the agent used the guidance.

After assessing a task, record **explicit** `helpful` or `unhelpful` feedback with `observe`. Supply the receipt, native task ID, outcome (`improved`, `unchanged`, `worsened`, `unknown`), attribution (`isolated`, `confounded`, `unknown`) and 1-1000 characters of evidence describing the baseline and any confounders. A task contributes once per memory, even across different recalls and content revisions. Identical retries return `recorded: false` without history writes; conflicting retries refuse with a remedy. Keep corrections or contrary evidence in the task's audited comments rather than inventing another task to inflate the sample. Record the observation once the assessment is ready: observations are immutable, including unknown outcomes.

Only isolated, known outcomes on a native terminal task with an explicit `completed_at` (or legacy `closed_at`) at or after recall and no later than observation are scored. An `updated_at` fallback never proves later completion. Confounded evidence is always unscored, regardless of helpfulness or claimed improvement. Unknown evidence and unfinished/pre-recall outcomes also stay unscored. The native lifecycle snapshot is retained at observation time; reopening a task later does not rewrite that historical assessment. Attribution and outcome direction are caller judgments, not an automated causal experiment.

`utility <slug>` reports one selected memory, including archived guidance. `recalls` is the lifetime native exposure denominator. `legacy_exposures` plus `lifetime.exposures` reconciles to that total. Each cohort includes observed/unobserved exposure counts, unique-task observations, helpful/unhelpful counts, complete attribution/outcome partitions, scored counts, disjoint unscored reasons, and scored outcome counts grouped by feedback. `observations` is the denominator for helpfulness and exclusion counts; each `by_feedback` row supplies its own `scored` denominator for outcome direction. Several tasks may assess one exposure, so task and exposure denominators differ. Confounded takes precedence over unknown, then unproven later completion, when assigning an exclusion reason. No percentages are fabricated for an empty cohort.

The `current` cohort selects only exposures of the exact current guidance hash; lifetime counts retain earlier versions. Neither report omits unobserved exposures nor promotes old feedback into a revised memory's score. `utility` makes no durable writes. Feedback never changes ranking, trains a policy, cancels, consolidates or deletes memories. Evidence remains on its original memory through consolidation; it is not transferred to a merged survivor. Native item history contains the individual receipt and observation records for audit; the compact report deliberately returns aggregates.

```ts
import { recall, observe, utility } from 'pm-memory';

const context = await recall('release checks', options);
// Apply the guidance, complete the native task, and compare with a stated baseline.
await observe('build', {
  ...options, recall: context.recall!, task: completedTaskId,
  feedback: 'helpful', outcome: 'improved', attribution: 'isolated',
  evidence: 'Same fixture and release gate; fewer failures after applying the checklist',
});
const evidence = await utility('build', options);
// Compare evidence.current.by_feedback.helpful.improved with its scored denominator.
```

[The public-tracker replay example](examples/outcome-utility.ts) copies an extracted public tracker into a disposable non-git directory, fingerprints the source before/after, and applies clearly labeled scripted annotations to six real historical tasks. It verifies idempotent retries and reports zero scored outcomes because those tasks predate recall or are confounded. Run `node examples/outcome-utility.ts <read-only-public-tracker-directory>`. This exercises real tracker data and refuses to claim measured task improvement from retrospective annotations.

## Harness usage

Claude Code can import and export its memory directory. Codex and pi can import AGENTS.md sections as files and consume recall/index directly. Cursor can import its rules directory. Shared visibility follows the host's tracker access and extension configuration. Federated task recall uses the trackers explicitly selected for the invocation.

Add this guidance to AGENTS.md (or the harness's equivalent instructions):

```md
## Long-term memory

At session start, run `pm memory index --budget 1500`, then
`pm memory recall "<current task>" --budget 800`.
Use `pm memory get <slug>` to read full context, then read linked pm items.
After learning a durable fact, use `pm memory remember "<fact>" --kind project`
with a stable slug, rationale and application guidance. Update existing slugs.
Never store credentials. Review `pm memory verify --root .` and
`pm memory consolidate` periodically; review proposals before applying them.
```

For a local Markdown artifact, extract the SDK packet's `text` field. CLI output remains a structured host receipt rather than writing an untracked MEMORY.md into the repository automatically.

## Time-bounded standing guidance

A pin gives standing guidance ranking priority. An explicit validity window additionally records when the **current content** is supported. Existing memories without windows keep their previous behavior. This is truth validity, independent of task deadlines, content recency and the `verified`/`stale`/`unknown` claim verdict.

```sh
pm memory remember "Run both release gates" --kind project --slug release-policy --pin
pm memory renew release-policy --valid-from 2026-10-21T00:00:00.000Z --valid-until 2026-11-21T00:00:00.000Z --evidence "Public release checklist reviewed and approved"
pm memory recall "release workflow" --budget 800
pm memory recall "release workflow" --validity label --budget 800 --json
pm memory index --validity label
```

Use canonical UTC timestamps with milliseconds. Start is inclusive; end is exclusive. Recall and index default to `--validity exclude`: scheduled, expired and content-changed guidance is excluded even when pinned. `--validity label` explicitly includes it for auditing, carrying `current`, `scheduled`, `expired` or `needs-renewal` plus both bounds. Labels and bounds are included in JSON/TOON token accounting. Label mode returns advice that may no longer apply; agents must honor its status. Semantic recall checks eligibility again after embedding before emitting rows. `get` returns the complete latest window and evidence; SDK callers can evaluate it with `guidanceState(memory, Date.now())`.

Renewals require an existing active pinned memory, explicit bounds and nonblank evidence; privacy checks reject credential-shaped evidence. Each successful renewal increments a revision under the shared process lock and writes the whole window in one native mutation. Earlier evidence remains in append-only native item history, including competing renewals. The last serialized renewal is current; it may deliberately shorten a window. A window describes the latest authored policy, not a historical reconstruction query. A failed native mutation retains its normal SDK refusal and retry contract.

The evidence digest covers title, description, body, kind, rationale, application instructions and tags. Changed content or removal of the pin yields `needs-renewal` until reviewed again. Recall counters and claim verification never renew validity, reset its bounds or refresh content recency. Evidence records an author's assertion; the package does not automatically establish that it is true. Direct tracker writers do not participate in the package lock.

```ts
import { renew, recall, get, guidanceState } from 'pm-memory';

await renew('release-policy', {
  workspace: '.agents/pm', author: 'release-agent',
  from: '2026-10-21T00:00:00.000Z', until: '2026-11-21T00:00:00.000Z',
  evidence: 'Public release checklist reviewed and approved',
});
const current = await recall('release workflow', { workspace: '.agents/pm', budget: 800 });
const audit = await recall('release workflow', { workspace: '.agents/pm', validity: 'label' });
const state = guidanceState(await get('release-policy', { workspace: '.agents/pm' }), Date.now());
```

Invalid bounds or policy, nonstanding targets and exhausted revisions produce `MemoryError` with `code: 'validity'` and a remedy (CLI exit 2); invalid persisted windows refuse with `schema`. Portable harness exports retain the validity contract as described below. Consolidation previews remain available, but applying a merge involving bounded guidance refuses before writes: revise the intended policy and renew its evidence explicitly.

## Portable policy windows

`memory export` writes the version 1 policy format for native/portable guidance,
including entirely unbounded and empty inventories. A purely legacy imported file
inventory keeps its legacy export only when every emitted file can be preserved byte for byte. Otherwise it uses the policy format. Both `--to agents-md` and `--to claude-code` produce `pm-memory-policy.json`, `memories/<slug>.md` body files and the harness index. Keep this directory
together. The index links to bodies and labels inclusive start/exclusive end bounds; it
never duplicates bounded text as unbounded advice. A standalone exported body or index
refuses import without its manifest.

```sh
pm memory export ./policy-copy --to agents-md
# Edit text below the policy marker in memories/release-policy.md.
pm memory import ./policy-copy --from agents-md --json
pm memory get release-policy --json
```

The exported `PortablePolicyManifest` contains an explicit format/version/harness, a
complete guidance inventory, semantic metadata, typed native relationships with portable
targets, pin state, immutable native identity and per-field baseline hashes and represented baseline edges,
an exported content snapshot hash, the latest `GuidanceWindow`, and
every renewal in revision order. Each renewal retains `from`, `until`, `recordedAt`,
`revision`, `contentHash` and `evidence` verbatim. Evidence may reference reviewed
documents or public tracker items. It remains an author's assertion. Earlier evidence is
retained in native history and the registered `memory_renewals` field after import and
re-export. Unbounded entries explicitly carry `validity: null` and an empty renewal
list.

Body markers bind their manifest policy, pin state and ownership baseline. Body edits preserve the old
evidence digest, so changed guidance becomes `needs-renewal`; import never renews it
implicitly. Changing bounds, removing evidence, skipping/reordering renewals, changing
the policy marker, missing bodies, unknown keys/versions and noncanonical timestamps
refuse with `MemoryError.code === 'validity'` and a restore/renew remedy (CLI exit 2).
Restore the original export before using `memory renew` with fresh evidence to author a
new window. Native edits win field conflicts, with a reason in the receipt; a conflicted item is
skipped as a whole, so only portable edits to other items can still apply. A newer
native renewal refuses an older import. A fresh export binds source-artifact edits to their
immutable history generation; restoring old document bytes does not restore old write
authority. Export again to review a later native document revision before editing it.
Adjacent files outside the inventory are skipped
with reasons. These integrity checks are not signatures: import only trusted exports; a
party that rewrites both the manifest and its markers can author a different policy.

### Imports and recovery

Portable import accepts up to 10,000 filesystem entries, including the source
root, subdirectories, empty files, and companion manifests. The traversal checks
this limit before it retains another entry. Ten thousand leaves room for thousands
of guidance files while bounding metadata that the separate 16 MiB byte ceiling
cannot measure. If a larger trusted inventory needs to stay together, set
`PM_MEMORY_IMPORT_MAX_ENTRIES` to a higher positive safe integer before running
`pm memory import`. This does not raise the byte ceiling.

Import applies the complete desired state of each source-owned field. Removing a
previously carried directive or wiki link removes that owned value through the SDK;
native-only metadata and links absent from the portable ownership baseline survive.
Content revisions update recency and invalidate previous verification in the same
item write. Renewal evidence remains bound to its original content digest, so edited
standing guidance requires explicit renewal.

**Imports are forward-only; conflicts are reported, never rolled back.** Each
item re-reads its current SDK document immediately before writing. Every field
changed by the actual SDK mutation must still equal its saved base; otherwise the
whole item and its dependent plan entries are skipped. The typed `import_conflict`
receipt names the immutable item, fields, base/current fingerprints and remedy.
Unrepresented fields, relationships, comments and dependencies remain native.

Imports validate the complete manifest, bodies, privacy and policy ancestry before
registering fields. Preview uses the same SDK mutation options as apply. A fresh
UUID accompanies the input digest, so A/B/A replays cannot reuse committed attempts.
An interrupted import keeps its successful writes. Reruns read current SDK values:
already-applied items are unchanged, remaining items are planned again, and native
conflicts are reported. Graph nodes are created before adding represented edges.
No import recovery path deletes, cancels, restores or reactivates an item.

Older owned intents, including plans without publication evidence, are discarded
with an append-only SDK workspace audit reason. Their frozen mutations and inverse
values are never executed. The import then re-plans from current state, preserving
native dependencies absent from the portable inventory. Foreign intent records
are retained with a skip reason. Only the exact package-owned intent is removed.

Per-item publication evidence records the SDK-normalized proposal and immutable
history position. It can finish recording a successful write after a crash; it
never authorizes a restoration. Portable field receipts use the SDK normalizer
and native history invalidates only values actually edited by a peer. Source
round trips that change nothing perform no item writes.

`commitWorkspaceTransaction` journals cooperating transactions; it does not
exclude ordinary native SDK/CLI writers. Source updates now run inside the SDK's
`withExpectedItemRevisions` with a public `readItemRevision` hash captured before
publication. The native item lock refuses a changed canonical revision. The final
SDK hook additionally rechecks saved field bases, complete birth evidence and
immutable history prefixes, including edits that return a field to its prior value.
Read-set dependencies still have domain ownership checks; this is not an atomic
multi-item import. Readers may see completed items before the remaining steps finish.

Public `readWorkspaceTransaction` and `readItemTransaction` inspect retained
receipts and occupied operation identities. No SDK journal file layout is decoded.
Recovery uses `abandonWorkspaceTransaction` only for an exact owned custom step,
with a forward-retention compensation. Foreign coordinators and SDK item-batch
plans are retained for their owner. Domain source writes deliberately keep the
custom coordinator: generic item-batch recovery can adopt an existing create id
and restore earlier values, whereas portable imports require positive birth
ownership and never reverse completed source writes.

Unknown frontmatter and Markdown sections belong to the imported document. Raw,
companion and canonical imports compare the complete UTF-8 document, including
key ordering, nested values, comments, BOM, CRLF and whitespace. An unknown-key-only
edit updates one record and survives the next export. The typed `HarnessDocument`
snapshot lives in native `memory_document`; `memory_policy_body` retains exact
policy body bytes when SDK normalization would otherwise remove them. Semantic
comparisons still use the SDK normalizer. Canonical guidance files include retained
frontmatter visibly; only their generated policy marker is excluded from the source
comparison. Native semantic overrides remain native until the corresponding source
field changes. Snapshot fingerprints in the portable baseline and ownership receipt
prevent overwriting a newer native document; the receipt identifies the conflicting
field and a fresh export authorizes a later edit. Older records without these optional
snapshots retain their existing source-history fallback. Malformed foreign snapshots
are skipped with a reason. Legacy documents are parsed from their current payload:
a file exported as plain Markdown can acquire frontmatter later, including `type`,
`metadata.type`, `description` and unknown keys. Export baselines describe the actual
current document, so unchanged files preserve native semantic overrides. If a native
SDK body is literal YAML text, canonical export adds an empty outer source mapping
before that body; importing it preserves the literal text and native metadata. Invalid
new source frontmatter refuses before tracker writes. Native policy bodies whose
metadata lives in the manifest retain their explicit Markdown body contract. Canonical exports explicitly report index artifacts and
their document snapshots as lossy when those artifacts are outside the inventory.

Creation admission compares the SDK proposal with an independently planned native
birth document. Hooks are scoped to the exact tracker. The `write-guard` observer
marks the domain admission check; native update revisions are also guarded under the SDK item lock.

Relationship validation checks the kind, target and every optional provenance field
(`created_at`, `author`, `source_kind`, `author_source`) in the first pure pass,
before schema, origin or history writes. Invalid provenance returns typed
`relationship` with a remedy; legacy edges without provenance remain supported.

Every exported record binds its originating tracker namespace, item id and SDK
creation-history hash in `origin` (also retained in `baseline.origin`). Slugs and titles are display hints,
never target selectors. The namespace is published once as package-owned
`memory-origin.json` in the tracker and travels with tracker copies. Native renames
cannot redirect an import to an identical same-slug replacement. A known deleted
origin refuses with typed `origin_missing`; `pm memory import DIRECTORY --from
agents-md --create` (SDK `createMissingOrigins: true`) explicitly recreates it, provided
its display alias is free. A never-seen remote origin can be first imported into a
fresh tracker. Older unbound policy inventories require a new export or explicit
creation; they never adopt a same-name native record. Recovery also guards immutable
lineage and discards older frozen plans before replanning from current state.

Export reuses original legacy bytes only when their decoded defaults and slug reproduce
every portable field, including kind, description, rationale, application, pinning
and tags. Those files ship with `pm-memory-origins.json`: a checksummed immutable
snapshot carries origins and retained native relationships. Keep the companion with
the whole exported inventory; edit the adjacent guidance files, not its payload.
Removing a wiki link from text never removes a retained edge. Supported text edits
are projected onto that snapshot and use the same validated policy/CAS transaction.
Native semantic edits select canonical policy output when raw bytes would be stale.
Older legacy records without ownership receipts use policy output whenever stored
edges or source wiki references make graph fidelity unproven. Legacy bookkeeping is
decoded only when attempting legacy output; policy output reads current SDK semantics.
Export receipts explicitly report `lossy: [{slug, fields, reason}]` for relationships
outside the inventory and SDK attribution provenance that fresh writes must reassert.
Canonical fallback also reports each omitted native index artifact with every lost
semantic field (`slug`, `title`, `description`, `body`, `kind`, `why`, `how`, `pinned`,
`tags`, `relationships`, `artifact`). Byte-preserved companions retain that artifact
record. Other expressible fields, including native slug renames and retained edges,
round trip; nothing is silently treated as absent.

Unrelated tracker readers can observe staged writes until
commit or recovery completes. Schema registration is idempotent and
precedes the item batch. The lease covers the state read, planning, preview and
publication, and releases last. Observed newer native revisions supersede this import even when their author and
transaction message match; native revision and domain history checks still apply. Relationship target ids are remapped to portable slugs and back, including
kinds, source references and author/time provenance; SDK edge authorship is reasserted
by its native mutation path. Import computes selective SDK additions/removals over the
represented relationship identities. An edge can be removed only if the current or a
previous portable document explicitly carried it; omitted targets remain unknown here.
Native Task, canceled, missing, artifact, foreign and otherwise unrepresented links stay
untouched. Native links added or removed after export also survive unchanged imports.
Unrelated native edge edits do not revoke authority over other portable edges. Mixed batches preview creations before updates so the SDK resolves new targets; represented legacy targets outside the input join the guarded read set. Legacy identity and provenance come from immutable creation history. A skipped target closes
transitively over every dependent row with the same reason before selecting mutations.
Unchanged compares current SDK content with incoming values through the SDK canonical
and mutation projections, including SDK-normalized dependency provenance. Saved input
bytes never establish that current content is unchanged. A
local target absent from an imported inventory refuses before writes. Exported links
to canceled, artifact or missing/non-memory targets are omitted from the portable local
graph and reported as `omitted_links: [{slug, target, kind, reason}]` in the typed export
receipt. Neither export nor re-import treats these receipts as deletion instructions. Foreign
records are excluded before decoding package metadata and reported as `skipped` entries.
An occupied import ID grants no ownership by itself. Planning validates the
full SDK birth; import recovery never reverses native writes. An independent private tracker applies the intended
node request through the SDK; its complete read-back document and immutable creation message are frozen in the intent
before native writes. The observed target never supplies expected metadata. Only
SDK-generated creation/update timestamps are excluded from that comparison. Extra
priority, custom metadata or dependencies remain foreign even with a copied creation
marker. The birth fingerprint also travels in immutable SDK creation history, so
tracker clones retain it without disposable transaction journals. A native birth
version makes missing or altered evidence a refusal rather than a legacy fallback. Edited retries
keep foreign births skipped; older unsealed markers use their publication receipts. Older intents are retired with an audit reason and replanned from current SDK state;
their frozen requests are never replayed. SDK mutation hooks check changed creation proposals immediately before persistence. Later edits
still own only represented fields. Legacy history fingerprints remain valid after
namespace initialization; explicit tracker namespaces and birth identities stay strict.
Native tag creates and updates use the SDK serializer, preserving comma-containing,
quoted, whitespace and Unicode tags across both harnesses.
Ownership and content use one certified SDK snapshot. Exports stage their complete directory and publish with
a rename; matching peer publication succeeds, differing publication refuses without
overwriting it.

Installed extension code stays outside item validation. When the tracker contains
packages, preview builds a private disposable projection from SDK-certified item
paths, admitted history streams and guarded SDK schema/settings, then runs the same
SDK mutation preview. Package dependency links and foreign files remain untouched.
Every projection boundary has crash and competing-native-edit coverage. Preview uses the
public host-bound `PmClient.previewItemMutations`; independent birth construction uses
`PmClient.commitItemMutations` in its disposable tracker. Staging does not certify
executable host hooks: source publication retains the attested host policy scope
and applies the same domain checks for directory and injected-host imports.

The existing CLI commands return compact host TOON or `--json` counts; policy imports
also return `skipped` entries with a slug, reason and optional typed `import_conflict`
containing the item, fields, base/current fingerprints and remedy. Bodies and renewal histories are kept in files
rather than echoed in the receipt. Refusals preserve their typed `code` and safe
`required` remedy in the SDK host's JSON error, including `origin_missing` and its
explicit `--create` option. SDK clients use `importDir`, `exportDir`,
`PortableImportOptions`, `PortableImportResult`, `ImportConflict`, `PortableExportResult`, `PortableGuidance`,
`PortablePolicyManifest`, `PortableBaseline`, `PortableFields`, `PortableOrigin`,
`LegacyOriginManifest`, `LegacyOriginRecord` and the pure `parsePolicy`/`parseLegacyOrigins` validators. See the [typed
example](examples/portable-guidance.ts) and [public-tracker validation](docs/portable-guidance-validation.md). The state-machine property executes 500 independent seeded
sequences (master seed `0x1363cafe`) with 22,933 SDK-read state checks over both
harnesses, older-manifest replays, native body/field/relationship edits,
whitespace/CRLF, link additions/removals, repeated delete/re-import generations,
peer edits at observed forward-publication and recovery boundaries and mixed bounded/unbounded guidance. Every
journal boundary is sampled across the model, including intent, each mutation and
the node, data and provenance commits. One hundred fresh-tracker branches include
foreign ownership arriving after a creation crash. Newer native edits after crashes, foreign ownership and restoring an
older native body are checked against the independent reference and no-dangling
invariant. Every
failing sequence prints its master seed, sequence seed, operation and step. One hundred
fresh Node workers run five sequences each, bounding Node 22 coverage bookkeeping
without reducing state coverage. The parent verifies each worker and its complete
SDK-read receipt; workers inherit coverage collection.
A separate legacy fidelity law runs 500 sequences with master seed `0x13631d07`.
It compares native SDK values after a fresh import, permitting only the exact fields
reported as lossy, and then tests post-export renames with identical replacements.
Inputs include retained edges after link removal, native field/slug edits, whitespace,
typed relationship additions/removals, native Task and canceled targets, and byte-preserved inventories from both exporting harnesses.
Three additional ownership laws each run 500 seeded sequences through both harnesses:
identity (`import(export(T))` into T changes no SDK-returned field), locality (only
explicit portable edits change), and foreign preservation (intervening native edits
survive). Their masters are `325300385`, `342209445` and `359118505`, with sequence
seed `(master + imul(index, 0x9e3779b9)) >>> 0`. The reference copies SDK state and
applies only the explicitly selected changes directly through the SDK; it imports no
production ownership/projection helpers. Every comparison includes unknown/native-only
fields, all relationship target classes and all registered built-in kind spellings. Each law
runs 250 bounded and 250 entirely unbounded inventories, with 250 native-origin and 250 genuinely imported-origin records.
Only the SDK-managed modification clock is excluded for records deliberately edited by
the reference. Identity compares every returned field, including that clock.

The legacy Claude/AGENTS/Cursor importer uses the same selective ownership and SDK
transaction machinery. Its unversioned wiki text proves additions, not removal
ownership, so absent references never clear native links. Existing original source
bytes and native bookkeeping remain untouched. Latest revised legacy source bytes are
retained in SDK ownership receipts for byte-preserving re-export; later native semantic
edits use the policy export path. The CLI and embedded SDK both delegate to these
importers; there is no separate package sync writer.

### Without git

Policy import/export, renewal and retrieval work in initialized plain directories,
with no Git executable or ancestor repository. GitHub synchronization and other
repository features of the pm host still require their own Git prerequisites.

## SDK

```ts
import {
  remember, recall, get, index, importDir, exportDir, verify, consolidate,
  MemoryError,
} from 'pm-memory';

const options = { workspace: trackerDirectory, author: 'my-agent' };
await remember('Run the build before review', {
  ...options, kind: 'project', slug: 'build', why: 'Catch regressions', pin: true,
});
const context = await recall('build review', { ...options, budget: 800 });
const full = await get('build', options);
const listing = await index({ ...options, budget: 1500 });
await importDir(sourceDirectory, { ...options, from: 'claude-code' });
await exportDir(outputDirectory, { ...options, to: 'claude-code' });
const evidence = await verify({ ...options, root: [sourceRoot, sharedSourceRoot] });
const proposal = await consolidate(options);
```

The memory operations below are asynchronous. The Git audit runs synchronously and returns a `PrivacyAuditReceipt`. `observe(slug, ObserveOptions)` returns `{slug, task, recorded}`; `utility(slug, MemoryOptions)` returns `UtilityReport`. `get(slug, options)` returns the full selected memory without counting a recall. `remember(fact, RememberOptions)` returns `{id, slug, updated}`. `recall(query, options)` and `index(options)` return `Packet` with `estimated_tokens`, `omitted`, `complete`, an optional recall receipt and either `memories` or `text`. `importDir(path, options)` returns imported/updated/unchanged/unresolved-link counts. `exportDir(path, options)` returns exported/byte-preserved counts. `verify(options)` returns checked/stale counts, `skipped: string[]` containing slugs for snapshots changed or archived during verification, and per-memory claim results. `consolidate(options)` returns proposals and whether application was requested. Exported types and function signatures document every option; `MemoryError` exposes `code` and `remedy`.

Embedded SDK clients use the same Knowledge schema as installed hosts. The host's generic `field` mutation option requires active extension registration; embedded calls instead use registered native schema options through `PmClient.run`. Verification with an injected client requires an in-process host with pm-memory's mutation hooks active; otherwise it refuses before writing. Host policies remain in force, and verification uses active host fields without repairing persistent schema before a guard refusal. Omit the injected client to use standalone verification. Certified `listAllComplete` reads prevent omitted/corrupt corpus entries from being silently ignored. Mutations share an SDK process-owned lock; two independent recallers cannot lose a counter increment. Direct edits through other tools do not participate in this package's outer lock.

## Evidence

Synthetic tests use real temporary SDK trackers without SDK mocks. They cover duplicate boundaries, a realistic fake-secret fixture, process-concurrent counters, randomized Unicode budgets, idempotent import, byte-identical export, claim verification, read-only consolidation and installed native output. Behavioral mutation proofs cover duplicate refusal, budget packing and source byte preservation. Tooling, scripts and the package entry point are included in all four 100% coverage thresholds; no source exemptions are configured.

The round-two private-copy proof imported 281 files (280 active facts and one index artifact). Re-import reported all 281 unchanged with no creates or updates. All 281 exported files were byte-identical. The 1,500-token index used 1,476 estimated tokens. The source copy, scratch tracker and exports were deleted after the independent audit.

Recall now returns 13 compact rows at budget 800, compared with three in the v1 replay; at budget 200 it returns two or three rows, compared with two. The same reference-selection rule uses strongest title word overlap, then smallest body vocabulary, then stable canonical key. The baseline replays the original ranking and packer on the same content; no private identities or content are published.

| Query | v1 packet rank, 800 / 200 | Round-two rank, 800 / 200 | Round-two tokens, 800 / 200 |
| --- | --- | --- | --- |
| codex forecast | 1 / 1 | 1 / 1 | 800 / 199 |
| merge driver | 1 / 1 | 1 / 1 | 799 / 196 |
| release workflow | omitted (rank 8) / omitted (rank 8) | 1 / 1 | 798 / 194 |
| coderabbit | 1 / 1 | 1 / 1 | 799 / 199 |
| pm-web hosted | 2 / 2 | 2 / 2 | 799 / 193 |

The round-two verifier reproduced 111 stale memories and 101 unknown memories across 280 active memories on a fresh private copy. Its earlier “20/20 precision” statement is withdrawn: checking path absence alone did not judge whether the text asserted a real file. Round three classifies complete tokens, checks portable suffixes across the roots, and treats basename matches elsewhere as unknown. Host-only paths, examples, patterns and temporary names also stay unknown. The new semantic audit reads surrounding sentences and independently enumerates file and directory names under the declared roots; only an assertion that a file exists or is used, with no full/suffix match (and no extension-bearing basename match), counts as true stale. The final run reports 48 stale and 216 unknown memories, with 101 stale claims. The fixed-seed stratified semantic audit judged 28/30 claims true stale (93.3%): 27/29 file claims and 1/1 contextual symbol claim. The file sample includes 13 basename claims, 13 extension-bearing paths and three directory paths. Two sampled verdicts were false stale despite independent absence checks; this is sampled semantic precision, not a population guarantee. No private source content or identities are included.

Unresolved wiki-link occurrences fell from 129 to 36. An independent source-name and file-alias audit confirmed all 36 refer to genuinely absent targets (33 unique missing targets). Consolidation proposals changed from 0 merges / 1 supersession / 189 archives to 0 / 1 / 0. These are historical round-two measurements. Review round one now uses content-change age, so operational verification no longer resets archival eligibility. No proposals were applied.

Behavioral reverts of only the extractor, import parser and recall function each produced one failing regression; restoring each fix passed. Native help and packed consumers confirm the pinned SDK carries argument and option descriptions and realistic examples, with no help-description SDK gap.

### Full-history privacy audit

Run `pm memory privacy-audit .` for TOON or add `--json`. Pass the root of a local Git repository or a bare clone. SDK consumers can call `auditPrivacyHistory(repository)` from `pm-memory` for the same typed receipt. A completed audit exits successfully in either disposition. Check `disposition` before treating the result as clean. Missing objects, shallow history, unreadable repositories and Git output exceeding the 64 MiB per-command limit fail the audit. The audit verifies each raw commit parent against the scanned inventory so a temporary shallow boundary cannot silently omit ancestors.

```ts
import { auditPrivacyHistory } from 'pm-memory';
import { encode } from '@toon-format/toon';

const receipt = auditPrivacyHistory('.');
const json = JSON.stringify(receipt, null, 2);
const toon = encode(receipt);
```

The recorded audit reviewed revision `e466e0fb826a5e94f4b2366cc0f9b4695dd05059` in a bare mirror of all 118 refs advertised by the public repository on 2026-11-29. Its 15 branches, 8 tags and 95 pull-request refs reached 5,149 distinct Git objects. The committed tree contained 337 tracked files. The disposition is **review_required**. Credential-shaped content occurred in 20 tracked files and 109 historical objects. Email-shaped content occurred in 15 tracked files and 555 historical objects. These counts include public identities and can include synthetic test material. Verifying whether a credential is live requires separate triage. Both receipts contain the captured revision, sorted unique starting object IDs and a digest of the ref inventory. [JSON receipt](https://github.com/unbraind/pm-memory/blob/main/docs/privacy-audit.json) · [TOON receipt](https://github.com/unbraind/pm-memory/blob/main/docs/privacy-audit.toon)

The audit checks each captured ref name, every committed path at HEAD with its blob, and every reachable commit, annotated tag, tree and blob. It reads raw commit and tag headers and messages, tree entry names, and stored blob bytes, including deleted files. Counts are units with a signal, counted once per category within each scope. Multiple paths to one blob count separately in the tracked tree and once in history. The recorded scan used pm-cli SDK 2026.11.27. The SDK classifies credential, private-network and home-path patterns. Email-shaped text, opaque bytes (NUL or invalid UTF-8), and incomplete SDK normalization also require review. File names, identities, and matched text are omitted from the receipt.

Ref scope is HEAD plus every ref present in the selected clone. The ref digest covers Git's refname-sorted lines of object ID, space, raw full ref name and LF. Submodule entries count as gitlinks. Their external repositories, LFS payloads behind pointer blobs, reflogs, unreachable objects, the index and uncommitted files are outside the scope. To repeat the audit against the current public refs, run `git clone --mirror https://github.com/unbraind/pm-memory.git pm-memory.git`, then `pm memory privacy-audit ./pm-memory.git --json`.

## Exit codes

| Code | Meaning | Remedy |
| --- | --- | --- |
| 0 | Success, including a dry-run proposal | Inspect the receipt |
| 2 | Invalid input, insufficient budget, schema/history/SDK or filesystem failure | Follow the safe remedy; check tracker health |
| 3 | Near duplicate or source/export conflict | Update the existing slug, force a distinct fact, or choose an empty export directory |
| 4 | Privacy refusal or incomplete Git audit | For memory writes, remove credentials or explicitly allow an intended email. For audits, select a complete local repository. |

`npm run release:check` and `bun run release:check` run the fleet gates. The CI workflow tests run the workflow's own steps with `bash` and `jq`, as GitHub's runners do: a local run without either tool skips those two tests and names the missing tool, while a run with `CI` set fails instead. The daily release gates the stamped candidate with the full npm and Bun checks. Hourly runs only reconcile release intent. The maintainer-controlled release approval still applies. [CI and release checks](docs/ci-tiers.md).

## Optional local semantic recall

Lexical recall remains the default (`--semantic off`). It also finds other forms of a word, such as "photo" for "photos" and "deletion" for "deleting": two words with a common stem and endings that belong together count for 80 % of an exact match. A common beginning alone does not: "policy" does not find "police". The endings are English, with the German plurals; in other scripts, words with the same first four letters or more, and at least 60 % of the longer one, count. A name or code that only one memory contains counts like a word in its title. Memories that share no word with the query are left out and counted as `unrelated`, except pinned ones; `pm memory index` lists everything. Use `pm memory recall "how do we ship a release" --semantic auto --budget 800` to try a locally installed embedding model, or `--semantic on` to require it. `auto` falls back to the lexical ranking with the single-line packet note `Semantic model unavailable; using lexical ranking.` Missing models, timeouts and invalid vectors follow this policy. Cache filesystem failures have separate permission, file-type and free-space remedies instead of suggesting model repair. `on` refuses model or cache failures with a remedy. Input-length rejection is isolated per document: packets include an accounted note that some memories lack embeddings and a remedy to raise the daemon context limit and clear the runtime cache, or use `--semantic off`. Such rows use zero cosine and still qualify for the exact-match boost and pin/age prior. `auto` also falls back to lexical recall under one writer lock after five changed snapshots; `on` reports a conflict instead. An empty recall corpus needs no model; semantic consolidation also skips the model when fewer than two active memories exist. The fallback note participates in the complete packet's token accounting and may reduce the number of emitted rows; the omission receipt and emitted-only counters still apply. Very small budgets can refuse when the receipt cannot fit.

The built-in `OllamaProvider` defaults to `embeddinggemma-2:latest` on loopback port 11434. Set `PM_MEMORY_MODEL=qwen3-embedding:0.6b-fp16` to select another **already installed local** model. Untagged names use `:latest`, including names with registry ports. Loopback access does not authenticate the daemon process. Trust the process and operator that own the local listening port before enabling semantic recall: an impersonating local service can receive the submitted memory text and query, and model digests are self-reported by that service. Requests use a dedicated direct HTTP agent so process-wide environment proxy settings cannot forward memory text or queries. It uses [Ollama's embedding endpoint](https://docs.ollama.com/api/embed) and resolves model digests from the [installed model list](https://docs.ollama.com/api/tags). Every embedding request revalidates local model identity, including direct SDK adapter calls. A changed revision detected during revalidation refuses before sending text. It never pulls models, follows redirects, or uses cloud-backed aliases. The CLI has no remote endpoint flag; SDK endpoint overrides accept HTTP loopback origins only. Discovery has a 1.5-second deadline and each embedding batch a 30-second deadline. Long inputs exceeding the model context are never silently truncated. Embedding requests treat HTTP 400 as document rejection only when its JSON error explicitly identifies input-length overflow. HTTP 413 retains input-rejection handling. Other HTTP 400 model/request errors retain the selected failure policy. Input-rejected document batches retry one memory at a time; rejected memories retain exact-match and prior evidence with zero cosine. Semantic consolidation skips these memories. Healthy document vectors and rejected-input markers cache, so subsequent calls skip rejected documents until their content or model identity changes. Daemon, model, malformed-vector and query failures retain the selected failure policy. Document batches contain at most 16 memories. SDK callers may supply a local `EmbeddingProvider` that throws `EmbeddingInputError` for isolatable document rejections; `LexicalProvider` explicitly supplies no semantic evidence.

Semantic recall scores each memory as **signed cosine + exact-match boost + 0.01 × prior**. The boost adds one point if the memory is the only one in the eligible corpus containing a whole query literal, matched case-insensitively. A single-token lookup can use any token containing a letter. In a longer query, a literal needs at least four characters and must contain a dot, underscore, digit or lowercase-to-uppercase transition, as in filenames, error codes and camelCase identifiers. A hyphen alone does not qualify, because ordinary words such as `long-term` contain it too; look such a name up on its own. Internal dots and hyphens stay with the token, so `orchard.routes.yaml` and `orchard.routes.yaml.example` are distinct. A memory earns at most one boost.

The prior is `(pinned ? 0.5 : 0) + 0.2 / (1 + ageDays)` using content age. Its semantic contribution is at most 0.007. Equal scores use slug order. Successful semantic recall includes `semantic.cosine`, `semantic.exact_match` and `semantic.prior_boost` alongside `score`. The output rounds each number independently to three decimal places. Recall rows include their source label. Imported content remains untrusted context even when similarity ranks it highly. Embeddings cover slug, title, description, body, rationale, application instructions and tags. The query is embedded separately. The adapter applies task prefixes from the [EmbeddingGemma model card](https://huggingface.co/google/embeddinggemma-2) and query instructions from the [Qwen model card](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B). Other local models receive raw text. Semantic recall retries a changed corpus at most five times. `auto` then ranks the latest corpus lexically under one writer lock, while `on` returns a conflict with a retry or `--semantic off` remedy. The packet accounts for score components, excerpts and omissions before updating recall counts.

Vectors live only in the selected tracker's `runtime/memory-embeddings/` cache. The model revision and input-format version select a hashed namespace; the complete embedded content selects a hashed entry. Content or model changes rebuild vectors, while recall counters, verification verdicts and timestamps do not trigger embedding work. Malformed entries and legacy rejection markers are rebuilt. Current rejection markers are reused until content or model identity changes. Daemon context-window settings are not part of the cache key. After changing the daemon context window, clear `runtime/memory-embeddings/` in the selected tracker so rejected inputs are retried. Rejection markers are versioned so legacy status-only markers cannot suppress retries after classification is corrected. Cache writes use private file permissions and atomic rename; a failed write follows the selected fallback policy. Queries are not cached. The cache carries its own ignore rule, including for custom tracker locations. Runtime files are never included in package archives; the cache is disposable and can be rebuilt. Old content revisions remain until runtime cache cleanup. Embeddings are derived private data: keep the runtime directory within the tracker's access boundary.

`pm memory consolidate --semantic on` reuses these vectors to add possible paraphrase pairs at cosine **≥ 0.90**, marked `previewOnly: true`. Similarity does not prove identical guidance: review contradictions and context yourself. Every semantic consolidation invocation is a dry run, and combining `--semantic auto|on` with `--apply` refuses before mutations. Both proposal paths exclude recorded supersession pairs regardless of content-age order. Existing lexical consolidation remains available with `--semantic off`.

## Retrieval benchmark

Run `npm run --silent bench` with an installed local model. Set `PM_MEMORY_MODEL` to select it, or use `npm run --silent bench -- --lexical-only` for a model-free run labelled `lexical-fallback`. The benchmark uses the production lexical and hybrid rankers. The old mix and signed cosine arms share the new mix's vectors. The workspace holds only invented data and is removed after the run. Semantic measurement requires a complete vector set and a single model revision across both fixtures.

The [paraphrase fixture](bench/recall.json) has 64 invented memories and 64 single-answer queries. The gold slug serves as the query ID. Sorting IDs by ascending SHA-256 hex of the UTF-8 slug fixes the first 32 as the design half and the last 32 as the held-out half. The [identifier fixture](bench/recall-identifiers.json) adds 16 invented memories and lookups covering identifiers, error codes, filenames and rare words, with similar distractors. Recall@k counts the fraction of relevant memories in the first k positions, averaged over queries. MRR averages the reciprocal rank of the first relevant memory. The benchmark measures full rankings before packet truncation and uses equal content ages.

The old mix displaced 32 of cosine's 47 first-place results. Across those 32 queries, the old winner's median weighted lexical advantage was 0.237326, while the gold memory's median weighted cosine advantage was 0.047780. Six old winners received the full lexical weight from a single matching term. For the confidential application passwords query, the distractor's match on `passwords` earned 0.30 despite raw lexical relevance of 4.006374. Its cosine of 0.739217 trailed the gold memory's 0.747106, yet the old mix scored the distractor 0.819452 and the gold memory 0.524974, dropping gold from first to tenth.

The design half selected exact-match lexical evidence before the held-out comparison. The installed `embeddinggemma-2:latest` run matched cosine on the design and held-out halves and put every exact lookup first. The [committed result](bench/embeddinggemma-2.fusion.results.json) records the model digest, both fixture hashes, split membership, per-query ranks and score comparisons. The [archived shipped run](bench/embeddinggemma-2.current.results.json) agrees on every paraphrase gold rank for the three original arms. These are measurements on the two synthetic fixtures.

| Queries | Ranker | recall@1 | recall@5 | MRR |
| --- | --- | ---: | ---: | ---: |
| Design | Lexical | 15.625% | 43.750% | 0.284653 |
| Design | Old mix | 25.000% | 59.375% | 0.401138 |
| Design | Cosine | 75.000% | 90.625% | 0.825497 |
| Design | New mix | 75.000% | 90.625% | 0.825497 |
| Held out | Lexical | 25.000% | 56.250% | 0.380364 |
| Held out | Old mix | 31.250% | 75.000% | 0.484314 |
| Held out | Cosine | 71.875% | 90.625% | 0.814896 |
| Held out | New mix | 71.875% | 90.625% | 0.814896 |
| Identifiers | Lexical | 93.750% | 100.000% | 0.968750 |
| Identifiers | Old mix | 93.750% | 100.000% | 0.968750 |
| Identifiers | Cosine | 87.500% | 100.000% | 0.937500 |
| Identifiers | New mix | 100.000% | 100.000% | 1.000000 |

The table is the committed run, from before the lexical ranker knew word forms and unique names. With them, the same fixtures give (2026-12-28, `npm run --silent bench -- --lexical-only`):

| Queries | recall@1 | recall@5 | MRR |
| --- | ---: | ---: | ---: |
| Design | 25.000% | 50.000% | 0.363884 |
| Held out | 25.000% | 68.750% | 0.433179 |
| Identifiers | 100.000% | 100.000% | 1.000000 |

A rank does not show what else recall returns. The [lookalike fixture](bench/recall-lookalikes.json) has pairs of invented memories: one has another form of the query word, the other a different word with the same beginning. The rule for word forms was written with the design pairs in view; the held-out pairs were written afterwards and measured once. Tokens are those of the returned rows, in the estimate of the host.

| Pairs | Rule | Answers found | Other memories returned | Tokens of answers | Tokens of others |
| --- | --- | ---: | ---: | ---: | ---: |
| Design | Common beginning (2026.12.28) | 12 of 12 | 8 | 291 | 193 |
| Design | Endings that belong together | 12 of 12 | 0 | 291 | 0 |
| Held out | Common beginning (2026.12.28) | 12 of 12 | 4 | 278 | 104 |
| Held out | Endings that belong together | 12 of 12 | 1 | 278 | 25 |

## Without git

Remember, renew, recall (including local semantic recall), get, index, import, export, verify, consolidation, observe and utility work in an initialized plain-directory tracker. They do not require a Git executable. Verification searches source trees independently of repository metadata; optional network checks still require explicit `--network`. Git-based release/changelog tooling needs repository history. Regression tests exercise semantic recall in a real non-git tracker with ancestor Git discovery blocked and a PATH containing no Git executable.

Writer ownership and recovery use the SDK lease protocol; this package's reviewed host minimum is 2026.12.3.
Native mutations and file export fence publication against successor takeover;
a stale writer refuses with `lock_lost`. Live or unverifiable owners remain
protected, and contention waits are capped at 30 seconds. These paths also work
without Git. See [writer lock evidence](ARCHITECTURE.md#writer-lock-recovery-evidence).

Every workflow job granted write permissions, including CodeQL, Dependabot and
reusable workflow calls, requires the exact repository `unbraind/pm-memory`.

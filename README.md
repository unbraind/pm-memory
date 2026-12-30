# pm-memory

pm-memory saves facts, feedback and standing guidance as shared Knowledge items. Hosts such as pm-web, MCP and pm-gpt need the extension and access to the tracker. The walkthrough uses a local tracker.

`pm-memory` is published on npm.

## Install and activate

Use pm-cli `>=2026.12.3 <2027` with Node.js `>=22.18.0` or Bun. If you already have `pm` on your PATH, initialize a new project and activate the extension. In an existing tracker, start at `pm package install`.

```sh
pm init my-project --defaults --agent-guidance skip
pm package install npm:pm-memory
pm memory --help
runtime=node
```

For local npm dependencies in a new project:

```sh
npm install "@unbrained/pm-cli@>=2026.12.3 <2027" pm-memory
npx --no-install pm init my-project --defaults --agent-guidance skip
npx --no-install pm package install ./node_modules/pm-memory
pm() { npx --no-install pm "$@"; }
runtime=node
```

For Bun in a new project:

```sh
bun add "@unbrained/pm-cli@>=2026.12.3 <2027" pm-memory
bunx --bun --no-install pm init my-project --defaults --agent-guidance skip
bunx --bun --no-install pm package install ./node_modules/pm-memory
pm() { bunx --bun --no-install pm "$@"; }
runtime=bun
```

In an initialized project, you can also activate with a temporary host:

```sh
npx --package "@unbrained/pm-cli@>=2026.12.3 <2027" pm package install npm:pm-memory
bunx --bun --package "@unbrained/pm-cli@>=2026.12.3 <2027" pm package install npm:pm-memory
```

`pm-memory` exports an SDK and has no standalone executable. Run npx or bunx
against the pm host. Installing the npm package alone does not activate it.
The shell functions above let the examples use the locally installed host.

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
Run the consent example in its own initialized, activated project. Use a
different project for the portable export examples.

```bash
pm memory remember "Run both release gates" --kind project --slug release-policy
pm memory grant release-policy --purpose release-review --fields title,body
view=$(pm memory view release --purpose release-review --fields title --budget 800 --json)
printf '%s\n' "$view"
packet=$(printf '%s' "$view" | "$runtime" -p 'JSON.parse(require("node:fs").readFileSync(0, "utf8")).manifest.packet')
pm memory withdraw release-policy --purpose release-review
pm memory manifest "$packet"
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
reports affected source IDs after withdrawal, regrant, source edits, closure or archive.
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
| observe | `pm memory observe build --recall "$receipt" --task "$task_id" --feedback helpful --outcome improved --attribution isolated --evidence "Same gate and fixture; fewer failures"` | Immutable explicit feedback linked to recalled content and a native task |
| utility | `pm memory utility build` | Compact lifetime/current-content counts, including excluded evidence |
| get | `pm memory get build` | Full selected memory, including its complete body |
| index | `pm memory index --budget 1500` | MEMORY.md-style markdown in `text`, ending with an omission receipt |
| import | `pm memory import ./memory-copy --from claude-code` | Idempotent import; native links from `[[slug]]` |
| export | `pm memory export ./memory-output --to claude-code` | Exact imported bytes or generated portable files |
| privacy-audit | `pm memory privacy-audit . --json` | Reviewed revision, ref tips, object and check counts, disposition |
| verify | `pm memory verify --slug build --root .` | Evidence verdict, timestamp and failing claims |
| consolidate | `pm memory consolidate` | Read-only duplicate, supersession and archive proposals |

`remember` requires `--kind user|feedback|project|reference`. Omit `--slug` for a stable content-derived key. An exact slug updates the same item and appends native history. Use `--update build` to require that the key already exists. Near duplicates at or above 0.82 normalized title-plus-body token Jaccard similarity refuse with the existing key and two remedies: `--update <slug>` or `--force-new --slug <distinct-key>`. `--why`, `--how`, `--pin` and repeatable `--link` add retrieval context and relationships. SDK clients may also supply tags.

Start with `remember`, then use `recall` and `get`. For `observe`, take `receipt`
from the `recall` field of a packet that includes the memory and set `task_id`
to an existing work item ID from `pm list --all`. For import, supply an existing
directory or file from the selected harness. For export, choose an empty
destination and a tracker without consent-managed sources in the export.

The privacy gate examines facts, rationale, application instructions, tags and imported source bytes before mutations. It refuses recognizable API/token prefixes, JWTs, private keys, password/key/secret assignments, authenticated URLs and credential-shaped token assignments. Complete values are checked by both the SDK scanner and the local compound-key policy. Credential names apply to nested object and array values, including numbers in single-quoted configuration text. Literal fragments adjacent to a reference count together. Local variable-reference exemptions never suppress an SDK credential finding; short plain `token:` accounting prose remains accepted. Whole-value resource limits refuse oversized or excessively costly input instead of inspecting a window (see [the credential contract](docs/sdk-adoption.md#credential-policy)). Emails require explicit `--allow-email`, also supported by import. Import reports every offending relative file, whole-document location and matched class before writing anything; edit the listed files or permit email explicitly. This heuristic is an input guard, not a proof that arbitrary prose contains no private information. Do not store credentials in memory.

The SDK scanner checks quoted keys, nested JSON objects and arrays, escaped JSON strings and numeric descendants. Credential refusals give the rule ID and the containing field path. The SDK's nested locations can contain original property names. [SDK numeric support](https://github.com/unbraind/pm-cli/issues/1802), [value-free nested paths](https://github.com/unbraind/pm-cli/issues/1816).

Recall defaults to 800 estimated tokens; index defaults to 1500. The entire packet, including the estimated-token field and omission receipt, is measured in both pretty JSON and native TOON with the host's UTF-8 byte estimator. An impossibly small budget refuses before counter writes. Recall packs compact rows first (slug, kind, pinned, description, score), in rank order; it then spends spare space on query-centered excerpts. A top result is never replaced by a smaller lower-ranked result. At 200 tokens a maximum-length slug retains its top row with the recall receipt; smaller budgets may refuse. Truncated excerpts carry an explicit marker pointing to `pm memory get <slug>`. Index entries may be omitted when oversized. All truncation is Unicode-safe. An index orders pinned guidance first, then kind, then recency.

### Recall by work item

Find the full work item ID with `pm list --all` and pass it to `memory recall-task`.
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

See the [measured public task recall example](docs/sdk-adoption.md#measured-public-example).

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

See the [two-tracker measurement and setup](docs/sdk-adoption.md#two-tracker-measurement).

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
pm memory remember "Review the standing release checklist" --kind project --slug standing-policy --pin
valid_from=$("$runtime" -p 'new Date().toISOString()')
valid_until=$("$runtime" -p 'new Date(Date.now() + 30 * 86400000).toISOString()')
pm memory renew standing-policy --valid-from "$valid_from" --valid-until "$valid_until" --evidence "Public release checklist reviewed and approved"
pm memory recall "release workflow" --budget 800
pm memory recall "release workflow" --validity label --budget 800 --json
pm memory index --validity label
```

Use an ISO timestamp with seconds and either `Z` or an explicit offset such as `+05:45`. Stored bounds and portable manifests use UTC with milliseconds. The start is inclusive and the end is exclusive. Recall and index default to `--validity exclude`. Use `--validity label` to audit scheduled, expired or changed guidance. Honor the reported `current`, `scheduled`, `expired` or `needs-renewal` status. Both formats count labels and bounds in the budget. Semantic recall checks eligibility again after embedding. `get` returns the latest window and evidence. SDK callers can evaluate it with `guidanceState(memory, Date.now())`.

Renewals require an existing active pinned memory, explicit bounds and nonblank evidence; privacy checks reject credential-shaped evidence. Each successful renewal increments a revision under the shared process lock and writes the whole window in one native mutation. Earlier evidence remains in append-only native item history, including competing renewals. The last serialized renewal is current; it may deliberately shorten a window. A window describes the latest authored policy, not a historical reconstruction query. A failed native mutation retains its normal SDK refusal and retry contract.

Closed memories remain available by exact slug through `memory get`. Reopen the native item before editing its guidance, renewing it or granting consent. Closing a source excludes it from recall and affects its prior consent packets. Withdrawal remains available.

The evidence digest covers title, description, body, kind, rationale, application instructions and tags. Changed content or removal of the pin yields `needs-renewal` until reviewed again. Recall counters and claim verification never renew validity, reset its bounds or refresh content recency. Evidence records an author's assertion; the package does not automatically establish that it is true. Direct tracker writers do not participate in the package lock.

```ts
import { renew, recall, get, guidanceState } from 'pm-memory';

await renew('standing-policy', {
  workspace: '.agents/pm', author: 'release-agent',
  from: '2026-10-21T00:00:00.000Z', until: '2026-11-21T00:00:00.000Z',
  evidence: 'Public release checklist reviewed and approved',
});
const current = await recall('release workflow', { workspace: '.agents/pm', budget: 800 });
const audit = await recall('release workflow', { workspace: '.agents/pm', validity: 'label' });
const state = guidanceState(await get('standing-policy', { workspace: '.agents/pm' }), Date.now());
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
# Edit text below the policy marker in policy-copy/memories/standing-policy.md.
pm memory import ./policy-copy --from agents-md --json
pm memory get standing-policy --json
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

See [import limits, conflict receipts and recovery](docs/sdk-adoption.md#imports-and-recovery).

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

Use `npm run --silent bench -- --lexical-only` for a model-free comparison. For the local-model run, use `npm run --silent bench` with an installed model. See [fixtures, method and results](ARCHITECTURE.md#retrieval-benchmark).

## Without git

Remember, renew, recall (including local semantic recall), get, index, import, export, verify, consolidation, observe and utility work in an initialized plain-directory tracker. They do not require a Git executable. Verification searches source trees independently of repository metadata; optional network checks still require explicit `--network`. Git-based release/changelog tooling needs repository history. Regression tests exercise semantic recall in a real non-git tracker with ancestor Git discovery blocked and a PATH containing no Git executable.

Writer ownership and recovery use the SDK lease protocol; this package's reviewed host minimum is 2026.12.3.
Native mutations and file export fence publication against successor takeover;
a stale writer refuses with `lock_lost`. Live or unverifiable owners remain
protected, and contention waits are capped at 30 seconds. These paths also work
without Git. See [writer lock evidence](ARCHITECTURE.md#writer-lock-recovery-evidence).

Every workflow job granted write permissions, including CodeQL, Dependabot and
reusable workflow calls, requires the exact repository `unbraind/pm-memory`.

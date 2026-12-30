# Architecture

## Data and history

Each fact is a native Knowledge item, registered as a custom type in the `knowledge` folder because the host does not ship a built-in Knowledge type. Titles are short headings; bodies retain full facts; tags participate in retrieval. Dependencies are native pm relationships, including `related` and `supersedes`. Comments explain consolidation decisions; all mutation history remains append-only. Export and consolidation verify history chains through the SDK before using them. Export names are compared without regard to case, including nested paths and reserved target index names; collisions refuse before publication. An exact original index can retain its reserved name.

| Registered field | Type | Meaning |
| --- | --- | --- |
| memory_slug | string | Unique key under the package writer lock |
| memory_kind | string | user, feedback, project or reference |
| memory_why / memory_how | string | Rationale and application instructions |
| memory_pinned | boolean | Standing guidance |
| memory_source | string | Harness and relative path class; never an absolute source root |
| memory_verified_at | string | Verification timestamp; empty after semantic revision |
| memory_reason | string | Confident stale claim reasons; cleared by verification when no longer stale |
| memory_verdict | string | verified, stale or unknown |
| memory_changed_at | string | Content-change timestamp, falling back to created_at for legacy facts |
| memory_merge | string | Pending idempotent merge receipt, cleared after completion |
| memory_recalls | number | Nonnegative safe-integer count of emitted recalls |
| memory_path | string | Validated relative original file name for export |
| memory_original | string | Base64 text containing exact imported bytes |
| memory_edited | boolean | Semantic update requires regenerated export |
| memory_artifact | boolean | Source index retained solely for lossless export |

Source bytes are durable item metadata, so shared tracker access includes access to imported files. The package never stages imports inside its own repository. The input privacy gate runs before schema or item mutations; imported emails require explicit opt-in. Unsafe source names, symlinks, non-UTF-8 files, unknown kinds, normalized slug collisions and conflicting semantic edits refuse.

The Store reads settings and registers fields through SDK schema operations. It certifies every full-corpus read using `certifyCompleteListResult`. Duplicate slugs, invalid counters, invalid verdicts and damaged history refuse. It uses SDK `acquireLockLease` with a process-owned `memory-writer` lock, a 3600-second TTL and a 30-second capped wait. SDK host and process-start evidence governs early dead-owner recovery, including PID reuse. Live, foreign and unverifiable owners remain protected by force-required stale handling. Every native client dispatch and external file export is fenced against successor takeover. See [writer lock evidence](#writer-lock-recovery-evidence) for regression coverage and the manual recovery procedure. The lock encloses full-corpus read, slug validation and every counter update across independent processes. Native item/schema writers retain their own locks. Recall tests release two independent Node processes concurrently, each recalling three times, then assert exactly six increments.

The outer lock coordinates pm-memory clients. Independent native pm updates can bypass it; operators should use the package APIs for slug and counter changes. A multi-item operation is a sequence of audited SDK writes, so a process failure may leave a partial import/verify/consolidation. Retrying idempotent source imports completes missing files and links. Existing history is never repaired or rewritten by this package.

Embedding requests run outside the writer lock. Consolidation captures the certified corpus and lexical proposals under the lock, then embeds that snapshot for its advisory preview. Semantic recall captures a corpus under the lock, ranks outside it, and reacquires the lock to validate the corpus and increment the latest emitted-row counters. Content or membership changes trigger a fresh ranking pass; counter-only changes do not invalidate the snapshot. After five conflicting snapshots, auto mode ranks and commits the latest lexical corpus under one writer lock; on mode returns a conflict and a retry or lexical-mode remedy. Default lexical recall reads, ranks, packs and increments counters within one critical section and one corpus read; it does not compare revisions or retry. Lexical consolidation applies retain the lock across planning and mutations.

## Similarity and ranking

Duplicate refusal computes Jaccard overlap of normalized distinct word tokens over title plus body. The threshold is inclusive at 0.82. The SDK supplies text normalization and Jaccard scoring. Unchanged remember calls compare trimmed bodies, retain verification and imported-source state, and preserve content age even when adding links. CRLF headings use the same first-line boundary as LF headings. Exact-slug updates keep one identity; explicit update requires an existing key; force-new permits a distinct identity. Import retains source duplicates to preserve every source file and lets consolidation propose merges.

Recall uses normalized query terms across slug, title, native description, body, rationale, application guidance and tags. Matching terms receive inverse-document-frequency weight `log(1 + N / (1 + df))`, normalized by `1 + log(1 + document_words) / 10`. Field weights are title 5, description 2, slug 1.5 and other text 1; the highest applicable weight wins for a term. This retains title specificity while including descriptive hooks. Lexical evidence is multiplied by 10, pinned guidance adds 0.5, and recency adds at most 0.2 with a one-day decay scale. Recency uses memory_changed_at, falling back to created_at; operational writes never refresh it. Each ranking pass captures one clock value for all recency priors and computes document frequency once per query term, keeping query membership work linear in the corpus size. Ties resolve by slug. The index orders pinned first, kind alphabetically, newest update first, then slug.

## Budget packing

The SDK exports `estimatePmOutputTokens`, whose estimator is `ceil(utf8_bytes / 4)`. The package uses the host's TOON encoder and pretty JSON representation and takes the larger byte count, including the final newline. Each proposed packet includes its omission receipt and a stabilized self-accounting token count. Only a fully measured candidate that fits is accepted. The index may skip oversized rows. Recall first packs compact rows in rank order, stopping when the next row cannot fit. Each complete prefix or excerpt candidate is accounted once; accepted packets retain that stabilized receipt instead of repacking all earlier rows. It trims the top description if necessary and refuses rather than skipping the top result; a 200-token budget can hold every supported top row. Remaining space is spent on top-result excerpts with explicit truncation markers. The packet is never oversized. A budget too small for the empty envelope refuses without counter updates. Randomized tests cover real SDK-created memory sets, multiple budgets, Unicode and omissions. Recall increments only rows accepted by the packer, after checking all emitted counters for exhaustion before any increment.

Recall excerpts center near the first matching query term and retain a bounded prefix around that location. Unicode normalization at truncation boundaries prevents lone surrogate output. Index rows use a short rationale/body hook and always end with an omitted-memory count. Full source text remains in the item for explicit follow-up reads.

## Import and export

Import first enumerates only regular files, validates all paths/content/privacy and parses metadata; only then does it enter the writer boundary. YAML handles quoted/block scalars and nested metadata. A narrow compatibility transformation quotes plain name/description values containing a colon for parsing only; original bytes never change. A valid kebab-case frontmatter name maps to the canonical slug; otherwise the normalized file stem is used, with a digest fallback for empty or long stems. Retained filenames supply legacy link aliases and byte-identical export names. Canonical names take precedence over aliases. The native description retains the frontmatter hook; semantic edits to it invalidate original-byte preservation. Privacy preflight scans each complete decoded file before any mutation, including credentials split across lines. It aggregates offending relative files and matched classes with line 1 for single-line input or a whole-document multiline location; matched values are never echoed. Both SDK and local credential scanners inspect complete values, including retained originals and rendered exports; resource limits refuse whole inputs instead of inspecting truncated windows. A changed original source revises the item through SDK updates. An unchanged source and already-existing wiki links produce no durable writes. Unresolved wiki-link counts are explicit.

Every original file, including MEMORY.md, is a Knowledge item. MEMORY.md is marked as an artifact and omitted from active recall/index/verify. Export of unchanged same-harness imports decodes original bytes rather than formatting YAML or Markdown again. Semantic edits generate portable content. Semantic fields are compared against the parsed original before preserving bytes, so edits through other pm surfaces cannot silently export an obsolete source. Empty files retain source identity through their relative name. Before writing, export checks histories, relative paths and destination conflicts. It inspects parents without writes, creates missing destination parents after preflight, stages exclusive files in a sibling temporary directory, applies the normal directory mode masked by the process umask, then renames the complete directory into place. Failed staging is removed; the destination stays intact. Identical existing exports are accepted. Current imported indexes retain original bytes only when their links exactly match all emitted facts; stale indexes are regenerated with sanitized titles and relative destinations; names requiring encoding are percent-encoded and angle-delimited. Both plain and angle-delimited current links are recognized for byte preservation. AGENTS.md includes added native facts and removes every retained original component occurrence when that component is archived or revised, preserving standalone content and unchanged bytes. Canceled imports are omitted before byte preservation. Export permits POSIX root-owned system links in ancestor directories while refusing user-owned links and destination links.

## Claim verification

The extractor classifies complete tokens before inspecting paths. File candidates have a recognized filename extension, an explicit relative, home-directory or absolute prefix, or multiple segments including a source directory such as src, scripts, test, docs, .github or .agents. Repository owner/name pairs are repo claims; scoped npm names and package-qualified subpaths are package claims. URLs, slash-joined flags, member expressions and known runtime calls cannot leak file substrings. Repeated claims retain their uncertainty context.

Candidate syntax alone does not establish current file use. Temporary names, glob/brace/placeholder patterns, abbreviated paths, joined filenames, undelimited directory pairs, process-search patterns, ignore rules, dependency exports, fenced examples and explicitly historical or hypothetical sentences stay unknown. These conservative heuristics can miss real stale references; they do not attempt general natural-language entailment. File extensions use a documented implementation vocabulary to distinguish filenames from member access.

File evidence uses repeatable explicit roots and a shared suffix index, including hidden files, nested Git repositories, empty directories and symlink names. Explicit paths can prove that a special entry such as a FIFO, socket or device exists, but special entries are never opened or searched. Parent roots subsume nested requests. Inventories ignore gitignore and prune node_modules, .git, dist and coverage at every depth. To resolve explicitly requested tracker-runtime references, .agents path names contribute to the path index; their contents remain excluded from symbol/flag text searches. Inventory uses an in-process directory walk and the same suffix index for path resolution. Queued directories are checked again with lstat before descent; a non-regular root refuses instead of producing an incomplete inventory. Text reads resolve confinement under the declared root and open indexed regular files once with O_NOFOLLOW. Reads use the validated handle and check for EOF even when stat reports zero bytes. The run cap is 64 MiB and the per-file cap is 8 MiB, with a one-byte overflow probe to distinguish truncation from an exact fit. All Markdown and Cursor rule files and tracker contents are excluded from source text evidence; the explicit workspace is excluded by both resolved and real paths even outside .agents or through a workspace symlink. Tracker file names remain in the suffix index for explicit path-existence claims; only their contents are excluded from textual evidence. Source code in memories directories and siblings sharing the tracker name prefix remains searchable. Entry enumeration is capped at 100,000 entries per root and the suffix index at 1,000,000 keys. Failed inventories refuse; incomplete text searches cannot establish absence.

Every root-relative and home-relative path suffix is indexed once, including the roots themselves. This resolves nested basenames and truncated home paths. Home anchors are stripped before claims are returned or reasons persisted. Absolute paths outside home, excluded/escaping paths, symlink escapes, raced-away indexed paths and unmatched home references outside the declared roots remain unknown. A missing extension-bearing path with a basename elsewhere is unknown with `basename found elsewhere: <relative match>`. Only asserted file candidates with neither a full/suffix match nor an extension-bearing basename match are stale, with `Path <p> not found under the given roots (add --root if it lives elsewhere)`.

Core CLI flags consult exported SDK contracts and source presence; an unknown-context flag is unknown. Symbols search enumerated source files in batches; absence requires a same-line nonambiguous filename context whose normalized indexed path belongs to the searched source files, rather than an excluded document, tracker file or directory context, and carries `symbol absent in <n> files searched`. All lexical claims are searched together. These checks establish textual evidence only.

No network calls occur without `network: true` / `--network`. Repositories stay unknown offline; opt-in checks invoke `gh repo view` with an argument array, and unsuccessful checks remain unknown. Package subpaths remain unknown; exact npm versions can be checked with bounded `npm view` calls. Registry-not-found versions are stale, transport failures unknown. URL HEAD returns verified for success, stale for 404/410 and unknown for other responses or transport errors.

One stale claim makes the memory stale. Verified requires at least one claim and every extracted claim verified. Any unknown evidence, or no claims, produces unknown. Claim checks run before taking the memory writer lock, and network subprocesses run asynchronously. Under the lock, verification rereads active memories and rechecks source evidence before registration can write. The device, inode and entry type supporting each successful path claim, including tracker paths excluded from text search, are checked again by that record’s SDK pre-write hook. Verification persists only snapshots whose complete SDK-normalized item hash and immutable history head still match. The final SDK pre-write hook compares both the live native revision and the SDK mutation base with the saved proof; SDK no-ops receive read-back validation. Any intervening native revision, including edit-and-restore ABA, supersedes the snapshot. Diagnostic timestamps never establish identity. Injected clients retain the host dispatcher and its policy hooks. Activation registers the async-local verification guard; a private read-only discovery operation must reach it before any update can be dispatched. Publication is awaited inside that host read scope so finalizers cannot clear hooks first. Missing or inaccessible guards refuse with a typed host_guard error. Injected verification uses the active field registry without persistent schema writes before that refusal. Only the default client uses the isolated standalone SDK scope. Changed or archived memories are skipped and excluded from the checked count. Each persisted result records a timestamp, verdict and confident stale reasons through native SDK updates and returns the failing claim alongside its type.

Guidance edits advance `memory_changed_at`, reset the verdict to unknown, and remove the previous verification timestamp and reason in the same native mutation. With the extension active, `pm update` prepares those fields and the mutation guard validates the proposed revision under the item lock. The task recall evidence projection also checks native history for a verification entry that covers the current guidance. This preserves verification across operational updates and detects guidance edits made with extensions disabled.

Bulk memory recovery requires the combined `update-many` checkpoint. If
publishing it fails, the apply receipt still reports the committed rows and the
checkpoint error. A combined rollback retains the independent row receipts and
reports any unreadable child checkpoints in `checkpoint_errors`.

## Consolidation

A certified snapshot produces deterministic proposals. Near duplicates use the same threshold as remember. A newer memory with at least 0.5 heading or slug-token overlap and explicit opposite guidance produces a supersedes proposal. Enable/disable negations are normalized first. Each side must have an exclusive opposite toggle or requirement signal with the same remaining subject at the duplicate threshold; ambiguous mixtures are refused. Always/never requires matching remaining guidance at the duplicate threshold. This remains a conservative lexical proposal rather than general semantic inference. An unused stale memory can be archived only when unpinned, its recall count is zero, it retains a confident stale reason and its memory_changed_at age meets minAgeDays (default 30). Verify and recall do not alter content age. Each memory occupies at most one action role per plan, including both endpoints of merge and supersession actions and archive sources. Selection reserves endpoints for link-only supersessions first, then eligible merges, then remaining archives, preserving deterministic snapshot order in the returned plan. Memories participating in proposed or existing supersession relationships cannot be merged away. Supersession sources and merge targets cannot also be archived in the same plan. A deterministic randomized invariant exercises all action classes and checks every endpoint. Supersession proposals to archive-bound targets are omitted, and an existing native supersedes edge suppresses a repeated proposal while leaving both memories active. A receipt records the target and exact resulting body before publication. Retries resume it even if similarity changed, set the same body and semantic metadata, cancel the source, then clear the receipt. Pending receipts reserve their endpoints before fresh proposals are selected; overlapping or self-referential pending receipts refuse before writes and require audited reconciliation.

Standalone replay preserves the content timestamp recorded in a version-2
receipt, including receipts written before timestamps advanced monotonically.
The SDK proposal must match the saved target digest before publication.

Without apply, no schema, comments, metadata or history changes occur. With apply, duplicate merges copy older context into the surviving body, add native links/comments and cancel the older item with a reason. Supersession adds a newer-to-older native supersedes link and a comment. Archives cancel the item with a reason. All originals and verified native history remain readable. Review dry-run proposals before authorizing application.

Interrupted merge receipts bind source and destination semantic revisions. Replay accepts only the original or already-published destination state; intervening edits, missing destinations and legacy receipts refuse before any planned writes, preserving the receipt for reconciliation. Existing and proposed supersession endpoints remain active during merge selection. Verification returns skipped snapshot slugs alongside checked results.

Export resolves every wiki reference against emitted facts and their actual re-imported canonical slugs before building aggregate indexes. Canceled, artifact, absent and ambiguous targets become plain text, preserving their visible reference text. Generated relationships omit canceled and artifact targets. Original bytes count as preserved only when reference reconciliation leaves them unchanged.

## Writer lock recovery evidence

The reviewed SDK floor is `@unbrained/pm-cli` 2026.12.3, with support bounded below the next major version. Raising the floor or the bound requires a detector-inventory compatibility review. The package delegates
acquisition, bounded waiting, host/process-start identity, recovery receipts,
cleanup gates and release to `acquireLockLease`. It never creates cleanup gates
or unlinks native locks. The diagnostic adapter reports PID and age when it
can read the owner. Missing or unreadable diagnostics preserve the typed
contention refusal. SDK lock-path and acquisition failures retain their
original errors. The SDK parses `PM_LOCK_WAIT_MS`, including the fail-fast
override of `0`. The default wait and `maxWaitMs` ceiling are both 30 seconds.
The TTL remains 3600 seconds.

The Store keeps each lease in an asynchronous operation context. Its client
fences native dispatches under that lease, and file export fences publication.
A stale writer receives SDK `lock_lost` before its next publication; its release
cannot remove a successor's lock. Each fence holds the SDK gate through the
publication callback. This does not make a multi-item operation transactional:
earlier completed writes remain if a later publication is refused.

`test/sdk-lock-protocol.test.ts` uses real child writers with Git unavailable
and ancestor discovery fenced in temporary non-git trackers. It protects a live
owner, recovers a recorded process-start mismatch despite a live reused PID,
and proves that expired writers cannot publish an item or file after a
successor takes over. Expiry is simulated by aging the recorded acquisition
time. `test/review-r11.test.ts` also kills an actual owner, recovers through the
SDK, exercises simultaneous recoverers, and refuses foreign, legacy and
unverifiable owners. No SDK mock participates in these regressions.

Foreign or legacy ownership requires manual verification: stop all writers on
every host, verify the recorded process is dead on its host, then remove only
`locks/memory-writer.lock` under the tracker and retry. Never clear a live or
unverified owner. PID reuse is recoverable only with SDK process-start evidence.

## Optional semantic retrieval

`src/embeddings.ts` defines an async installed-model identity and batch embedding interface. The loopback-only Ollama adapter rejects cloud aliases during model discovery and refuses redirects and oversized inputs. A dedicated HTTP agent bypasses global environment proxies, and untagged model names canonicalize to `:latest` before discovery and embedding. The lexical adapter returns no semantic evidence. Loopback is a transport boundary, not process authentication: the daemon operator and listening process must be trusted, and installed digests are self-reported. New providers must preserve local-only execution and change identity whenever weights or preprocessing change.

The retrieval cache is disposable tracker runtime, separate from Knowledge items and append-only history. Namespace keys hash model identity (including its installed digest and format version); entries hash every embedded retrieval field. Cache vector and marker reads run in batches of at most 16 concurrent reads. Only missing or malformed entries are cache misses; filesystem failures retain a cache-specific diagnostic. Batches fill cache misses with private atomic files. HTTP 400 responses are document rejections only when a JSON error explicitly identifies input-length overflow; HTTP 413 retains input-rejection handling. Other HTTP 400 model or protocol errors remain strict. Confirmed document rejections retry individually; only rejected rows lack vectors, retain zero cosine in recall and are omitted from semantic pairs. Both consumers attach a partial-evidence note and recovery remedy; recall accounts this note in the packet budget. Model, transport, protocol and query failures remain strict in on mode. Rejected inputs cache private versioned rejection markers in the same model/content namespace, so repeated reads do not resubmit them. Legacy status-only markers are reassessed rather than trusted. Content or model changes permit a fresh attempt. Daemon context-window settings are not included in cache keys; after changing the daemon context window, operators must clear the selected tracker's `runtime/memory-embeddings/` cache to retry rejected inputs. Operational metadata does not invalidate embeddings. Query vectors remain transient. Reads validate finite nonzero vectors with consistent dimensions before cosine calculation. Invalid evidence cannot participate in ranking. Recall and consolidation normalize each vector once per ranking pass and compare clamped dot products; the recall query norm is also reused.

Semantic recall starts from signed cosine. A whole query literal contributes a single unit boost when it occurs in exactly one eligible memory. Bare one-token queries can qualify directly. Prose supplies literals of at least four characters with a dot, underscore, digit or camelCase transition; hyphenated words and short abbreviations stay ordinary words. Token comparisons ignore case and preserve internal filename and identifier separators. Matching scans the same fields as the embedding input and counts distinct memories, so repeating a literal within one memory contributes the same evidence as one occurrence. Slug resolves equal totals. The separate prior remains `(pinned ? 0.5 : 0) + 0.2 / (1 + ageDays)`, scaled by 0.01 for a contribution of at most 0.007. Rejected document embeddings use zero cosine and can still supply an exact match and a prior.

The recall packet includes the cosine, exact-match flag and scaled prior when semantic ranking succeeds. The packet builder counts those fields, fallback notes and omission receipts in both output encodings before updating emitted-only recall counters. All modes preserve source provenance for untrusted context. Off mode ranks lexically in one read/lock section. Auto handles provider or cache failures with a lexical packet and a safe note. On mode fails explicitly. The process-safe writer lock protects capture and commit, with semantic ranking between those critical sections. A changed corpus triggers a retry and increments always use current counters. Each model request is bounded, while total work depends on uncached batches and retries. Task recall and federated task recall use the lexical scorer and their own task-linked ordering.

Semantic pairs sort by ascending content age with slug ties, preserving the older source convention. Lexical and semantic pair loops both respect recorded supersession in either direction, even after a content edit reverses age ordering. Pin-only updates preserve content age while retaining the established verification reset and edited marker; retrieval-content edits also refresh age. Consolidation skips embeddings for fewer than two active memories; otherwise it shares the cache but only previews semantic candidates at cosine 0.90 or higher. It refuses semantic apply before opening the mutation path. Lexical proposals remain available; semantic evidence is advisory and cannot establish equivalence or absence of contradiction. The benchmark uses production ranking code and disposable local storage for two invented corpora. It compares lexical, old mix, signed cosine and new mix, with SHA-256-ordered design and held-out halves for paraphrases and a separate identifier fixture. The committed result records model and fixture identity, each query's rank in all four arms, and score evidence for the old winner and gold memories. Strict measurement requires complete vectors and one model revision. Explicit lexical fallback is available. The model-free tests replay a recorded rank reversal and verify that the pin and age prior resolves equal-cosine results.

Public SDK adoption details, scanner supplements and forward-only transaction
semantics are documented in [sdk-adoption.md](docs/sdk-adoption.md).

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

# Public SDK adoption

## Other install methods

For Bun in a new project:

```sh
bun add "@unbrained/pm-cli@>=2027.1.2" pm-memory
bunx --bun --no-install pm init my-project --defaults --agent-guidance skip
bunx --bun --no-install pm package install ./node_modules/pm-memory
pm() { bunx --bun --no-install pm "$@"; }
runtime=bun
```

In an initialized project, choose npx or bunx to activate with a temporary host:

```sh
npx --package "@unbrained/pm-cli@>=2027.1.2" pm package install npm:pm-memory
bunx --bun --package "@unbrained/pm-cli@>=2027.1.2" pm package install npm:pm-memory
```

The package exports an SDK and runs its commands through the pm host.

## Host compatibility

The supported peer range is `>=2027.1.2`: the first version with `schemaAddFields`, and a reviewed detector inventory
(its rules have the same names as in 2026.12.3). There is no
upper bound, because the first number of a pm version is the year and says nothing about a redesign.
Newer hosts work without a package release; the runtime finding policy refuses unknown findings from
any newer runtime conservatively, so lockstep releases are not required for safety. Raising the floor
requires reviewing the public rule union and passing the real SDK compatibility fixtures. Real temporary trackers exercise
public transaction readers, supported abandonment, host-bound batch staging and
birth construction, and locked expected revisions. Source publication retains its
forward-only domain coordinator because generic batch compensation restores
values and create replay adopts existing ids. Those semantics cannot replace a
portable birth proof. Field ownership, history prefixes, ABA detection, dependency
read sets and positive complete-birth evidence remain required. New coordinator journals carry
a package marker in public recoveryData, bound to transaction, author and step.
Recovery validates it before publishing or abandoning a receipt, including under
the abandonment lock. Legacy unmarked coordinator receipts remain untouched; their native
forward writes remain readable and are never reversed. The one exception is a
legacy unmarked snapshot journal: recovery resumes it after the legacy ownership
and native-publication checks described below, so its publication intent is
not lost.

Before dispatching a portable create, the package decodes the independently
staged birth with the SDK. The final mutation guard compares the full canonical
document with that birth, normalizing only the two generated timestamps. The
hook avoids a redundant TOON encode/decode pass within the SDK's five-second
budget. The birth history seal and publication hash retain their existing format.

The private preview runs native SDK creates and updates in order and checks
slug uniqueness in its single-writer copy. Deleting the copy handles preview
failure. In the live tracker the locked create guard still checks the complete
corpus for a competing slug. Each native write records a compact, checksummed
proposal in the existing intent envelope. Its committed journal proves the
write, so recovery can settle that proposal even if the import stopped before
replacing or removing it. Recovery then replans against the current tracker.

## Native mutation guards

Guard discovery is a read-only evaluation with `dry_run: true`. The SDK
resolves its actor from the intended author using the native attribution
chain. A preview cannot certify an actual write. Publication still runs the
revision guard against the host's unchanged context while the native item lock
is held. For an in-scope portable update, the SDK evaluates host mutation
guards in its disposable preview using the same plan author as the write.
Standalone schema registration binds its fenced client to one extension-free
scope across type and field writes.

## Credential policy

`scanMutationSecrets` owns shared provider keys, AWS ids, private-key markers,
password rules and entropy-based assignments. It scans quoted keys, nested JSON
objects and arrays, escaped JSON strings and numeric descendants. Refusals retain the package's
privacy code and message. Command output includes the rule ID and the path of a
package-owned field or the document root. Value-free paths to nested members are
tracked upstream. When the host blocks a mutation after package preflight, its
expected error provides a guard code and omits the structured findings. The
command reports that code at the mutation root. [SDK numeric support](https://github.com/unbraind/pm-cli/issues/1802), [value-free nested paths](https://github.com/unbraind/pm-cli/issues/1816).

The SDK also reports home paths and private network identities. Those findings
are excluded here: package identity/path rules retain their existing scope, and
credential admission must not treat an operator path as secret content. Email
consent, retention and identity/path checks stay local. Email consent never
bypasses credentials.

Narrow supplements retain the stronger existing policy:

| Rule | Reason |
| --- | --- |
| Generic literal assignments | Eight-character low-entropy values and aliases such as pwd/access token are outside the SDK entropy heuristic. The SDK now recognizes quoted JSON/Python keys, nested arrays/objects and XML values under its own supported key names; memory-specific short-value alias compatibility remains stronger than its entropy rule. The package checks SDK-negative inputs for its additional aliases and literal length threshold, including JSON scalars and bounded nested string copies. Free-text assignments with bracketed or quoted wrappers apply the same literal policy to the unwrapped value. Bare angle-bracket wrappers can contain quotes. Inside a quoted scalar, a complete angle-bracket wrapper must fit within the decoded value. Environment references remain locally exempt subject to the SDK union below, and the placeholder exemption is restricted to recognizable secret-manager placeholders: `redacted` or letter-only words joined by spaces, underscores or hyphens. The exact `[scrubbed]` assignment marker is also accepted. Other bracketed digits, symbols or credential material are not placeholders and refuse through the same literal policy. |
| Generic sk/pk/rk prefixes and short GitHub keys | Legacy prefix refusal starts at 16 characters, includes short Anthropic-style keys, and has no word-end boundary for generic keys. SDK provider-specific floors, exclusions and boundaries differ. |
| Authorization headers and URL passwords | The shared scanner has no equivalent header or URL-authority rule. |
| JWT stream scan | Use the union of the old header/payload/signature thresholds and the SDK thresholds, preserving safe short JWT-shaped text while scanning complete segments within the resource bounds below. |
| Mixed-case or long private-key markers | The SDK literal marker is uppercase; complete markers can contain long prefixes without a separator before PRIVATE KEY. The whole-marker supplement preserves this SDK-positive case and the stronger case-insensitive policy. |
| Encoded credentials | The SDK handles its own normalization rules. The package also inspects bounded transport-decoded views for percent and Unicode escapes, NFKC, legacy provider prefix/AWS case and invisible controls. Escape runs are consumed once, preserving ordinary backslashes without quadratic retries. Remaining repeated encoding refuses safely at the limit. Invalid UTF-8 bytes become replacement characters in the inspection view, so a malformed suffix cannot conceal valid credential bytes. |

Every admission and export check evaluates the union of SDK credential findings
and the local compound-key policy over the complete value. Neither scanner
receives a prefix, window, collapsed projection or masked reference in place of
the original. Complete transport-decoded views receive the same union check.
Import checks each complete source document; export checks all emitted fields,
decoded retained originals and exact rendered output bytes before publication.
Multi-line import refusals report a whole-document location because the SDK
findings do not expose safe source offsets.

The SDK private-host matcher exhibits quadratic behavior on some long dotted or
hyphenated noncredentials even without an at-sign. A linear resource guard
refuses the whole value with the typed privacy error before scanning when it
exceeds 1 MiB, or when the sum of each identifier run's length multiplied by its
dot/hyphen count exceeds 2,000,000. It never substitutes a partial inspection.
Ordinary long documents below those bounds remain accepted; adversarial deadline
controls retain their original limits and accept a safe typed refusal.

The local policy exempts complete standalone environment references, recognizable
placeholders and the exact `[scrubbed]` marker, but these exemptions never erase
an SDK credential finding. Complete bare and braced environment references,
such as `password=$BUILD_PASSWORD` and `password=${BUILD_PASSWORD}`, pass the
SDK's reference check. An npm auth assignment such as `_authToken=${BUILD_TOKEN}`
or an assignment with a literal continuation still refuses. The SDK measures
annotations inside a quoted password value as literal text. Put explanatory
text outside the quoted value or in a separate JSON member. Separate adjacent
assignments with whitespace or a statement delimiter so the scanner reads them
as independent values. The local policy also recognizes parenthesized prose up
to 200 characters at a value boundary when the SDK accepts the complete input. The generic literal policy
includes passphrase aliases with the same eight-character floor.

New admission rules run before schema/item writes. Native history and older
persisted records remain readable; emitted content still passes export policy.
CLI privacy refusals supply a redacted recovery command and argument list so the
host cannot echo refused content through its default JSON or text recovery bundle.

Credential checks run before export origin setup, including decoded retained original documents. Refusals identify the native record id and field (including `document.original`) without echoing content, retain the underlying refusal category, message and remedy instead of replacing them with a generic cause, and rethrow failures that are not privacy refusals so defects never masquerade as policy. Checks also run on exact output bytes before publication. Existing records remain readable; credential-bearing legacy content cannot be emitted. Export retains its existing email-consent behavior. JSON string wrappers have a four-level inspection budget; malformed escaped credential declarations refuse safely without echoing their content.

The explicit policy keys are checked against the public `SecretGuardFinding["rule"]` union. New findings default to refusal until their category is reviewed. The bounded peer range documents the reviewed compatibility floor without coupling routine host upgrades to a package release; raising its floor or upper bound requires reviewing the public rule union and passing the real SDK compatibility fixtures. Known identity/path findings stay local, and provider detector grammars remain SDK-owned. Nested objects retain their enclosing credential key when inspecting scalar descendants. JSON inspection gives each member a unique inspection key before parsing, so every duplicate assignment and its original credential context survives, including nested object/array values. Free-text JSON string inspection also checks overlapping unescaped quote boundaries, so stray prose quotes cannot hide serialized declarations. Local reference exemptions never override SDK findings; short-scalar policy remains unchanged.

SDK 2026.11.11 adds quoted-key, nested-value and XML inspection under its own supported credential names. The local parser remains necessary for the broader memory key/value policy tracked upstream in [pm-cli#1704](https://github.com/unbraind/pm-cli/issues/1704). One case-insensitive key grammar recognizes optional alphanumeric prefix components separated by underscores or hyphens and the credential suffix families, including `db_password`, `client_secret`, `GITHUB_TOKEN`, `aws_secret_access_key` and `stripe_api_key`. Bare assignments, reference classification, quoted and escaped declarations, bracket wrappers and inherited JSON member context share that grammar. Complete key boundaries preserve ordinary settings such as `token_budget`, `max_tokens` and `output_token_budget`; the existing value floors and placeholder exemptions remain in force.

The local assignment scanner checks credential values in objects and arrays embedded in prose, including single-quoted or unquoted members. Descendants inherit the credential name, and numbers use their JSON spelling for the length check. A non-JSON assignment can have up to 256 open containers at once. Opening another refuses the value, even if the input ends before the containers close.

The short npm authentication member retains a separate SDK check using the flat
npm configuration spelling. The SDK's JSON scanner currently omits that member
when the value is short. [pm-cli#1817](https://github.com/unbraind/pm-cli/issues/1817)

On admission and portable output, adjoining quoted and bare literals count toward one value, including in assignment text carried inside JSON strings. A standalone environment reference such as `pwd=$SOURCE` contributes no literal characters. In `pwd=x$SOURCE`, the preceding bare character makes the whole reference spelling count as literal, including any bounded annotation. In `pwd="${X}ab"`, the suffix `ab` counts toward the value. Angle-bracket wrappers retain their existing policy.

Unreadable transaction receipts surface a safe typed transaction refusal rather than being treated as missing ownership. Revision conflict fingerprints retain the current revision found by the SDK locked write and the original expected history value.

JSON credential inspection tokenizes quoted strings at their known start and
stops after an unterminated token; malformed input falls back to the existing
free-text policy. Valid JSON still retains every duplicate member and its
original enclosing credential key.

Operational error translations retain the original typed failure as a
non-enumerable `cause` for SDK diagnostics. CLI JSON and TOON output continue to
use the safe domain message and remedy. Content-parser refusals omit raw syntax
errors that may contain refused input. Packed npm/Bun consumers run explicitly
under `test:install`, outside ordinary unit and coverage discovery.

Quoted JSON tokens, free-text scalars and nested wrappers share precomputed
quote boundaries. Each backwards pass visits every character once, including
escaped quotes and YAML doubled single quotes; malformed suffixes cannot restart
an unbounded regex search. The 2,318-case compatibility digest is captured from
the prior matcher, and the 100k escaped-quote regression rejects use of the old
backtracking matcher independently of wall-clock timing.

Imports and exports have a separate 16 MiB total wire-inventory limit, including
policy and legacy-origin companions. Oversized inventories refuse with a remedy
to split the batch. The importer reads bounded bytes through the same regular
file handle it validates. It can probe to distinguish EOF from a misleading
size report without admitting bytes beyond the budget. Directory listings,
child opens and parent transitions use verified Linux procfs directory
descriptors. The walk holds at most two source descriptors regardless of
depth. Without a verified descriptor lookup path, directory imports refuse
before enumerating children. Import individual regular files on those hosts,
or use a host with accessible Linux procfs to restore a complete policy
manifest and its bodies together. The importer rechecks the source inventory
before writing. Portable name
validation applies to imported regular files, including their relative parent
segments. An empty directory contributes no import path. If a source
changes, retry against a stable copy. Filesystem diagnostics retain the system
error code without the source operand.

Aggregate identifier work also has a separate 32,000,000 ceiling and a
split-and-simplify remedy. Companions use that budget while decoded metadata,
original documents and emitted body files retain complete per-value inspection
and the 1 MiB limit. The regression inventory contains 220 benign 4 KiB files and
round-trips through both supported export harnesses.

Publication intents remain durable until their receipt is committed or a named
check proves that no publication is needed:

| Clearing point | Required evidence |
| --- | --- |
| `publishPending` and `writeForward` clear `plan.publication` | The SDK committed the exact reconstructed ownership result, or the complete native hash, history length and history digest still equal the saved pre-write generation. |
| `writeForward` replaces an earlier publication | `publishPending` first settles that publication; an unresolved receipt prevents the next write. |
| `commitPortableBatch` completes after a post-write conflict | Any retained publication is settled before returning to whole-plan retirement. |
| `pendingImport` retires a forward plan | Its publication has settled and its marked attempt coordinator, whose step only records the input identity, has retired. |
| `pendingImport` retires a legacy plan | Known SDK coordinators are absent or committed, or every expected native generation is unchanged. Interrupted coordinators with changed native data retain the intent. |
| `removeIntent`, called after recovery or completed import | No publication remains, and the lease still owns the exact observed intent payload. |
| `retireOwnedTransaction` retires a marked SDK coordinator | Exact package marker, author and single-step ownership are required. Snapshot callers first prove their publication resolved; the attempt coordinator only records the input identity. Unmarked, committed and already abandoned journals are left intact, and SDK audit history is retained. |
| `performMerge` clears `memoryMerge` | Complete immutable source and target history proves publication and source cancellation; the final native guard certifies both revisions while clearing the receipt. |

Unmarked snapshot journals resume under the legacy author and single-step
identity checks, in addition to the exact native publication proof. Marked
journals also require the package recovery marker. A foreign, unrelated or
unverifiable receipt preserves the intent. Recovery appends no inverse native
write, and replaying a committed receipt cannot duplicate the item mutation.
The public `commitWorkspaceTransaction` contract returns only committed results;
an interruption throws before either caller can clear its publication intent.

Export checks non-artifact records before choosing output. Retained artifacts
are checked only after all legacy fallbacks have been ruled out, before origin
initialization and companion publication. Policy output omits artifact records,
including when a native body edit selects that output late in the export.

## Measured public example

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

## Two-tracker measurement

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

## Imports and recovery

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
example](../examples/portable-guidance.ts) and [public-tracker validation](portable-guidance-validation.md). The state-machine property executes 500 independent seeded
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

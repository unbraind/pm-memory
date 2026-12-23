# Public SDK adoption

The supported peer range is `>=2026.12.3 <2027`: the floor is the reviewed detector inventory and
the pinned development host, and the bound stops before the next major so an unreviewed redesign
cannot be claimed. Hosts inside the range upgrade without a package release; the runtime finding
policy refuses unknown findings from any newer runtime conservatively, so lockstep releases
are not required for safety. Raising the floor or the bound requires reviewing the public rule union
and passing the real SDK compatibility fixtures. Real temporary trackers exercise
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

# Test CPU cost

Measurements use Node 26.13.0, the pinned pm SDK 2026.12.15, and CI's quick test depth. The runner invokes one file at a time with the normal file watchdog and the test's own worker settings. CPU seconds are GNU time user plus system time for the test process and its reaped descendants. Profile durations are elapsed time summed across calls. They overlap when work is nested or runs in different workers.

Temporary trackers, package installs and previews were created under an isolated temporary directory below the home directory. The baseline uses the source at `64b9834`. GNU time samples use the same test-name filters and depth on both revisions.

## Baseline profiles

| Scenario | CPU seconds | SDK loads (CPU seconds) | Tracker init (elapsed seconds) | Schema field writes (elapsed seconds) | Complete lists (elapsed seconds) | SDK previews (elapsed seconds) | Intent saves (elapsed seconds) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Grammar law | 129.24 | 3 (1.40) | 121 (12.84) | 25 (3.84) | 1,492 (26.77) | 210 (94.32) | 714 (5.68) |
| 25 large sources | 52.00 | 1 (0.46) | 9 (1.46) | 75 (6.79) | 88 (3.37) | 3 (12.30) | 156 (39.89) |
| Fresh export law | 82.32 | 1 (0.45) | 153 (13.59) | 1,275 (102.81) | 417 (7.70) | 51 (16.05) | 240 (2.01) |
| Preparation crashes | 77.90 | 1 (0.46) | 160 (17.75) | 1,225 (91.07) | 397 (6.56) | 55 (13.33) | 194 (1.47) |
| 200,000 tags | 17.34 | 1 (0.46) | 4 (0.84) | 50 (5.63) | 7 (0.28) | 1 (0.78) | 4 (0.82) |

The grammar law launched two batch workers with a combined wall duration of 336.19 seconds. The other four scenarios recorded zero explicit CLI or Node starts inside the test bodies. Their memory-writer lease acquisition counts and elapsed totals were respectively 553 / 5.01 s, 5 / 0.04 s, 99 / 0.82 s, 145 / 0.89 s and 3 / 0.02 s. These totals include uncontended filesystem work. The instrumented promise timers and file-sync entry points recorded zero completed sleeps and zero explicit file-sync calls in those five cases. The sleep counter excludes SDK retries scheduled through the global timer.

A one-item probe traced SDK initialization, creation, preview and update. It recorded zero `fsync`, `fdatasync` and `flock` calls, and two `clock_nanosleep` calls totaling 0.000023 seconds of syscall time. SDK loading took 0.50 CPU seconds. Previewing a one-item update took 0.315 CPU seconds and performing the same update directly in an isolated tracker took 0.032 CPU seconds. The SDK preview creates a disposable tracker and prepares compensation while evaluating the mutations.

The packed npm consumer took 197.07 CPU seconds. It made 61 npx calls and 43 direct Node calls from the acceptance test, alongside one npm pack and one npm package installation. The direct Node calls took 175.18 elapsed seconds. The npx calls took 164.41 elapsed seconds. Packing took 1.92 elapsed seconds and installing took 17.74. The warm CLI and npm package-manager costs belong to the existing SDK/toolchain. These measurements did not produce an upstream issue.

## Evidence retained

- The fresh export law checks all 48 combinations of three legacy adapters, eight native fields and two output harnesses. Each destination is an independent empty SDK tracker with its own origin. Creating the field definitions once leaves native edits, actual export and import, and independent SDK read-back in each case.
- The preparation recovery test executes 47 interrupted imports and verifies both ordered renewals after each retry. A real probe records the exact native schema prefix before each selected write. The target still makes the selected write and reaches the live interruption point. Each clone allocates its own origin and runs the full retry.
- The private projection sweeps each execute 13 cases. The crash sweep still checks preserved native rows, one convergent retry and a stable replay. The competing-edit sweep still commits a native peer edit at each observed boundary and checks its body and relationship after retry. Cases clone native documents and their histories and create their own foreign package link.
- The grammar law keeps all 50 quick sequences and all 500 full-depth sequences, their original seeds and all three transitions. Both the importer and independent SDK oracle still read back each transition. The verified replay supplies the next transition's starting state and the last SDK oracle read supplies the fresh-destination comparison.
- Forward crash, peer and bootstrap workers keep the original schedules and depth slicing. The parent records boundaries during a real import. Workers confirm the exact kind of checkpoint when injecting a peer write or interruption. Peer writes still run in a separate OS process.
- The release consumer runner builds one archive. Each consumer still installs it independently. The packed install cases keep package-manager entry-point calls for installation, discovery and privacy audit. The later CLI checks run the declared package binary in a separate Node or Bun process per invocation. Eight document edits and four grammar edits per runtime now write fixture bytes directly. Each actual CLI mutation and SDK read-back still runs. The shipped-file inventory, documentation, SDK behavior, exit status and safe refusal assertions remain in their original tests.

## Failure checks

Each regression below was applied to the product in a disposable copy. The corresponding test exited 1. The worktree contains the normal product code.

| Test group | Deliberate regression | Observed failure |
| --- | --- | --- |
| Grammar law | Write an incorrect body through the forward writer | The independent SDK comparison failed for sequence 0 |
| Fresh export law | Persist an incorrect portable description | The first fresh SDK read-back disagreed with the source |
| Preparation crashes | Drop the original renewal from imported history | The recovery assertion refused incomplete renewal ancestry |
| Private preview crashes | Persist an incorrect body on retry | The second import failed the unchanged count |
| Native edits during projection | Bypass the final body comparison for the peer revision | The peer case reported an update where zero were expected |
| Forward boundary workers | Refuse to recover a pending publication | A linked forward crash worker failed its rerun |
| Packed consumers | Remove the installed CLI command route | The shipped CLI test caught an unredacted source operand |
| Packed install and direct CLI | Rename the installed export command | The independent CLI process rejected the first lossless export |

## Implementation

Portable import validates with the actual SDK inside one disposable tracker. Update-only projections apply the ordered updates directly there. Create projections stage the edge-free nodes and their relationships together, then use the SDK's first item revisions for independent birth evidence. Configured host previews retain their SDK path. The live importer still checks the exact target revision, dependency reachability and publication receipt.

The publication guard reuses the history stream that verified the native document. It reads a certified metadata inventory to check aliases. The intent writer compares bytes already validated under its lease and parses and checksums unfamiliar bytes. The privacy work budget is measured once for each distinct transport view.

Reproduce a focused comparison with the same Node release and depth on both revisions.

```bash
PM_TEST_DEPTH=quick PM_TELEMETRY_DISABLED=1 PM_SENTRY_DISABLED=1 \
  /usr/bin/time -f '%U %S %e %x' \
  node --import ./test/support/file-deadline.ts --test --test-concurrency=1 \
  --test-name-pattern='current grammar law' test/portable-grammar-law.test.ts
```

The release consumer runner additionally preloads `test/support/consumer-archive.ts`. For a timed acceptance file, build `dist` before invoking the runner and use the same test-name selection on both revisions.

The packed install file used 312.95 CPU seconds at baseline and 252.67 seconds after the archive, launcher and fixture changes. Its npm case went from 273.51 to 201.98 elapsed seconds and its Bun case from 172.29 to 135.53. Both cases passed.

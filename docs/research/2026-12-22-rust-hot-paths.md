# Would Rust make school-os faster?

> 🤖 Written by Claude Opus 5.6 (AI) on behalf of the owner.

Checked 2026-12-22 on commit `8ba4860a`. Question: which parts of school-os, if any, are worth writing in Rust, which are better fixed in TypeScript or SQL, and which should be left alone? The server's language is already decided until 2027-06-01 ([ADR 0010](../adr/0010-typescript-backend.md)). This note is about single functions and jobs.

## Not verified

- **The fixes are not in the product.** They ran only in trial copies. This pull request changes no code.
- **The machine was not idle.** A browser, a desktop and other services kept the load average between 2.5 and 5.4 on 4 cores. The large gaps are far bigger than this noise. The small ones may not be.
- **Few runs for the slowest cases.** The 13,400-row preview ran twice per side. Today's code ran once for 30,600 rows (9.5 s in the last run, 7.9 s and 10.1 s in earlier ones).
- **The backup after the fix is an estimate.** Only its slow step was timed with the fix, not a whole backup.
- **A very large grades import may fail.** The save step takes one database lock per grade. In PGlite (PostgreSQL in memory, room for about 12,800 locks by its settings), 13,400 locks worked and 30,600 failed with "out of shared memory". The normal server setting has room for about 6,400. No import that large was saved on the real server, because its lock table is shared with other databases.
- **Query counts do not match the docs.** The docs give about 210 queries for the classroom burst after issue 696. This run counted 985 to 1,426 for the whole server on a cold start. The difference was not explained.
- **Not tested:** real school files, Windows, Docker, the browser demo, and Rust inside a school's install.

## Answer

**Nothing in school-os is worth writing in Rust now.** The tool found real problems, but a small change in TypeScript or SQL fixes almost all of each one.

Two things are worth fixing soon:

1. **Importing grades freezes the school's server for everyone.** With 13,400 grades, the preview took 14 seconds. During that time, another person's page did not load. A small TypeScript change cut this to 0.4 seconds with the same answers.
2. **The daily backup gets much slower as the school's history grows.** With 100,000 history entries, reading that one table took 12 seconds. A different way to ask the database took 0.7 seconds and returned the same rows.

A Rust version of the grades import was built and tested. It is faster than the fixed TypeScript, but only by about 0.1 to 0.3 seconds, on a job that runs a few times a term.

## Ranked candidates

"Measured" means timed for this note. Times are medians.

| # | Part | Who notices, and how often | Today | Best TypeScript or SQL | Rust | Do this |
|---|---|---|---|---|---|---|
| 1 | Grades import: working out the changes (`planRecords`) | Everyone online, each time someone previews or saves a file | Preview over HTTP: 14.4 s for 13,400 grades, 1.66 s for 1,675 | 0.41 s and 0.10 s | About 0.04 s less for 13,400 grades (estimate) | **Fix in TypeScript** |
| 2 | Backup: reading a large table (`streamRows`) | Nobody waits, but it loads the database daily and before upgrades | 11.9 s for 100,340 rows; whole backup 14.9 s | 0.7 s; whole backup about 4 s (estimate) | No gain: the time is in PostgreSQL | **Fix in SQL** |
| 3 | Backup: checking older backups (`keysInBackups`) | Nobody waits, but memory matters on a 2 GB server | With 14 older 30 MB files: 7.3 s more, and 980 MB of memory instead of 256 MB | Not built. Read one older file at a time and keep only its file list | Not needed | Fix in TypeScript |
| 4 | Family import: finding families (`proposeFamilies`) | Office staff, about once a year | 0.05 s for 290 students, 0.74 s for 600, 2.3 s for 1,000 (work only; the 600 figure also includes saving decisions) | 0.05 s for 600 | Not built | Fix when a school has over 500 students |
| 5 | Every request: fewer database queries | Everyone, all day | About 15 queries for each saved change | Not built | Rust cannot remove a query | Continue the work of issue 696 |
| 6 | Every request: Drizzle's `is()` type check | Nobody | 8 to 12% of server CPU | Remembering its answers saved about 4% in one test and nothing clear in the others | Cannot be split out | Leave alone |
| 7 | Reading text from uploaded PDFs | Nobody waits: it runs in the background | 0.14 s for 2 pages, 0.39 s for 100 | - | A C++ tool took 0.02 s and 0.09 s | Leave alone |
| 8 | Full export, 100,000 history entries | The principal, rarely | 1.04 s; others wait up to 0.35 s | - | Not built | Leave alone |
| 9 | Standards import (5,000 items), OneRoster export, class overview | Rare, or too fast to see | 32 ms, 47 ms, 0.4 ms | - | - | Leave alone |
| 10 | Developer commands | Developers | See below | - | The slow ones are already native | Leave alone |

Issue [#729](https://github.com/Today20092/school-os/issues/729) covers a standards file at the 20 MB limit, which is much larger than the file in row 9.

## Where the server spends its time

`pnpm load` ran three times without a profiler. All calls succeeded.

| Scenario | Read p50 / p95 (3 runs) | Write p50 / p95 (3 runs) |
|---|---|---|
| Classroom burst | 715 / 1128, 781 / 1204, 721 / 1161 ms | - |
| Palette search | 214 / 522, 216 / 531, 219 / 518 ms | - |
| Morning rush | 23 / 46, 23 / 43, 24 / 46 ms | 6 / 20, 6 / 15, 6 / 14 ms |
| Outage reconnect | - | 222 / 986, 164 / 1064, 163 / 754 ms |

Load average before each run: 2.04, 3.82, 3.24. Two further runs recorded CPU time between the first and last request:

| Scenario | Elapsed | Server CPU | PostgreSQL CPU | Server busy |
|---|---|---|---|---|
| Classroom burst | 963, 1153 ms | 1066, 1238 ms | 489, 615 ms | 100% |
| Palette search | 539, 495 ms | 402, 393 ms | 691, 701 ms | 92% |
| Morning rush | 29.9, 30.0 s | 8.3, 8.4 s | 4.8, 4.8 s | 29% |
| Outage reconnect | 5.0, 5.1 s | 4.7, 4.9 s | 3.1, 3.1 s | 97% |

Server CPU can be higher than elapsed time because Node also uses helper threads.

So the docs' finding holds: in a burst, the server's own work is the limit, not waiting for the database. The docs say 60 to 90% busy. This slower machine showed 97 to 100% in the burst and the reconnect.

A CPU profile (a separate run) splits that work:

| Share of server CPU | Burst | Search | Rush | Reconnect |
|---|---|---|---|---|
| Node itself, mostly sending data | 36% | 40% | 45% | 51% |
| Drizzle, building queries and reading rows | 22% | 24% | 25% | 24% |
| school-os code | 14% | 15% | 8% | 8% |
| Zod, checking data | 8% | 2% | 4% | 1% |
| pg, the database driver (all packages) | 6% | 10% | 8% | 8% |

The largest single item, 14 to 27%, is `writev`. This is the operating system sending data, mostly one query at a time to PostgreSQL. Rust makes the same system call. No single function of ours is large enough to move to Rust. Each query is also thousands of small steps between our code and Drizzle, so a Rust part would have to replace Drizzle, which is the rewrite that ADR 0010 rules out for now.

Fewer queries is what helps. One example: each saved change also runs `delete from idempotent_request`. That was 788 of about 11,900 queries in the reconnect test. A timer could do this instead.

## The grades import

**Cause.** For each row, the code looks for the student by checking each person in turn. For each person it checks, it searches the whole list of imported records again. The work grows with rows × people × records. The fix builds an index once and looks each item up directly. It changes about 20 lines in one function of `packages/contract/src/import-records.ts`.

**The real server, over HTTP.** Another signed-in person loaded a page again and again during the import. The answers were identical.

| Action | Today | Fixed TypeScript | Longest wait for the other person |
|---|---|---|---|
| Preview 1,675 grades (5 runs) | 1659 ms (1559-1789) | 101 ms (85-204) | 1654 → 86 ms |
| Preview 13,400 grades (2 runs) | 12.7 and 14.4 s | 0.27 and 0.41 s | 14.4 → 0.38 s |
| Save 1,675 grades (3 runs) | 2635 ms (2358-3197) | 871 ms (832-1032) | 1773 → 118 ms |

For the 2-run row, the ranked table shows the slower run of each side. A grades file of 13,400 rows is 290 students with 5 or 6 classes each and 8 pieces of work per class.

**Rust against the best TypeScript.** The function alone, 9 interleaved runs. The Rust times include turning the data into text, crossing into Rust and reading the answer back.

| Rows | Today | Fixed TypeScript | Rust addon | Rust as WebAssembly | Rust without crossing |
|---|---|---|---|---|---|
| 2,040, first import | 576 ms | 11.7 ms (10.7-20.0) | 7.4 ms (7.1-8.2) | 7.9 ms (7.4-10.3) | 4.7 ms |
| 2,040, same file again | 1362 ms | 13.7 ms (12.4-24.2) | 8.4 ms (7.9-8.6) | 8.6 ms (8.2-8.7) | 5.7 ms |
| 30,600, first import | 9471 ms (1 run) | 184 ms (170-224) | 98 ms (95-103) | 95 ms (92-109) | 61 ms |
| 30,600, same file again | not timed (8,160 rows took 5757 ms) | 417 ms (396-472) | 122 ms (118-166) | 121 ms (119-143) | 116 ms (noisy; 83 ms in an earlier run) |

Rust is 1.6 to 3.4 times faster than the fixed TypeScript. In time, that is 4 to 295 ms. The TypeScript fix alone saves 0.6 to 9.3 seconds.

**Correct answers.** All versions gave the same plan for 400 small, messy files and for the large files. The repo's own 42 import tests passed with the TypeScript fix. The first Rust version was wrong: 254 comparisons failed, because it saved only the changed fields of an assignment. The tests found it, but it shows the risk of keeping the same rules in two languages. The Rust version also covers only grades, not staff, classes or enrolment, and it does not read numbers such as `0x10` as TypeScript does.

**Cost of Rust here.**

- About 190 lines of Rust repeat rules that already exist in TypeScript.
- CI and the Docker build would need Rust, and an addon needs one build for each system (Linux, Windows). The addon was 862 KB and its build folder 157 MB.
- The browser demo cannot load an addon. WebAssembly (260 KB) avoids both problems and was as fast, so it is the better choice if Rust is ever needed.

## The backup

`streamRows` asks for 1,000 rows at a time, in storage order. PostgreSQL's plan shows that it reads and sorts all remaining rows for each page (about 150 ms per page for 100,000 rows). Twice the rows took three times as long:

| Rows | Today | Database cursor |
|---|---|---|
| 50,000 | 4.04, 4.23, 3.96 s | 0.36, 0.44, 0.34 s |
| 100,340 | 11.91, 11.85 s | 0.68, 0.67, 0.81 s |

A cursor reads the table once and hands over 1,000 rows at a time, so memory stays low. The contents matched by checksum. The whole backup took 14.9 s, of which Node's CPU was 2.3 s. Each grade change adds a history entry, so a school of 290 students can reach 100,000.

## What the tool said

[fast-anything](https://github.com/EL4CTEO/fast-anything) 3.2.0 runs a command, finds the slow functions and tests a change in a private copy. It suits this repo when a small script calls one function. It cannot measure the running server, so `pnpm load` used Node's own profiler.

| Trial | Verdict | Before → after (whole command, 7 runs) | 95% range |
|---|---|---|---|
| Grades import, TypeScript, call by call | **Inconclusive**: "Cases missed every planted bug". The test file was too uniform | - | - |
| Grades import, TypeScript, whole command, messy files | **Verified**, and the tool's winner | 1.86 s → 0.43 s, 4.33× | 3.72-4.47× |
| Grades import, Rust addon, first try | **Rejected**: a compiled file was in the source folder | - | - |
| Grades import, Rust addon | **Verified** | 1.86 s → 0.42 s, 4.44× | 4.40-4.65× |
| Family import, TypeScript, first try | **Rejected**: a different answer when two rows share a line number | - | - |
| Family import, TypeScript | **Verified**, 262 calls replayed | 1.37 s → 0.62 s, 2.22× | 2.17-2.48× |

These times include about 0.4 s to start Node. That is why TypeScript and Rust look the same here. The ranges overlap, so the tool prefers the version that stays in TypeScript. Its `--port` plan listed C++ and Rust, said "Prefer the original language", and named no clear target.

## Developer commands

One run each, during other work on the machine.

| Command | Elapsed | CPU | Peak memory | Written in |
|---|---|---|---|---|
| `pnpm lint` | 356 s | 62 s | 3.5 GB | Rust and Go |
| `pnpm typecheck` | 18.6 s | 40.7 s | 3.4 GB | Go |
| `pnpm test` | 298 s | 429 s | 1.2 GB | TypeScript, with PostgreSQL |
| `pnpm build` | 9.3 s | 16.7 s | 0.7 GB | Rust and TypeScript |
| `pnpm check:unused` | 4.1 s | 4.1 s | 0.3 GB | TypeScript |
| `pnpm format:check` | 2.5 s | 1.3 s | 0.15 GB | Rust |

Lint waited for most of its 356 seconds. It needs 3.5 GB, and this machine had about that much free, so memory is the likely limit.

## Suggested follow-ups

No issues were filed.

1. Index the lookups in `planRecords`, with a test that a large file stays fast.
2. Read backup tables with a cursor in `streamRows`.
3. Check a grades import of more than 6,400 rows on a separate database, then replace the lock per grade if it fails.
4. Read only the file list from older backups in `keysInBackups`.
5. Move the `idempotent_request` cleanup to a timer, and look for other queries that each save repeats.
6. Index the lookups in `proposeFamilies` before a school with over 500 students joins.
7. Look at Rust again only if a job still takes over a second after a TypeScript fix, and its time is in our own code. Start with WebAssembly.

`pnpm install` also marks `apps/server/src/admin.ts` as changed on Linux, because it makes the file executable. Saving that mode in Git would stop the false change.

## Method

Machine: Dell Inspiron 3847, Intel i5-4460 (4 cores), 7.7 GiB RAM, Ubuntu, Linux 7.0.0-48. Node 26.13.1, pnpm 11.21.0, Rust 1.100.1, PostgreSQL 18.7 in the shared `school-os-pg` container. Crates: napi 3.17.0, napi-derive 3.8.0, serde 1.0.230, serde_json 1.0.157, built with `--release`, link-time optimisation and one codegen unit.

Only generated data was used. The scripts were kept outside the repo and deleted after the run. In the commands below, `<dir>` is that folder:

```sh
npm i @el4cteo/fast-anything@3.2.0          # in a temporary folder
node apps/server/load.ts                    # what `pnpm load` runs, 3 times
NODE_OPTIONS="--import=file://<dir>/probe.mjs --cpu-prof --cpu-prof-interval=500 --cpu-prof-dir=<dir>" node apps/server/load.ts

fast-anything scan --no-infer -- node <dir>/grades.mjs 290 2 again
fast-anything plan --native --details --session ID --focus packages/contract/src/import-records.ts::planRecords
fast-anything plan --port --details --session ID --focus packages/contract/src/import-records.ts::planRecords
fast-anything scan --whole --no-infer --json -- node <dir>/grades2.mjs 290 1
fast-anything prepare --native --session ID --focus packages/contract/src/import-records.ts
fast-anything verify --session ID --attempt a1 --runs 7
fast-anything prepare --port --target rust --session ID --focus packages/contract/src/import-records.ts
fast-anything verify --session ID --attempt a2 --runs 7 --build '["node","native/build.mjs"]'
fast-anything scan --no-infer --json -- node <dir>/fam.mjs 600

node apps/server/src/admin.ts backup --dir <dir>/bk
```

- `probe.mjs` recorded process CPU, event-loop use and the container's CPU counter from the first to the last request.
- `grades.mjs` and `grades2.mjs` made a grades file for 290 students with 7 classes each, called `planRecords`, and printed a SHA-256 of the plan. `grades2.mjs` added 60 messy files: repeated, unknown and blank cells, bad dates, closed periods and scores a teacher had edited.
- The `is()` test alternated three runs with the change and three without. The morning rush was shortened to 8 seconds. Server CPU in the reconnect was 4844 to 4928 ms without and 4596 to 4731 ms with.

The core of the grades fix, for whoever picks it up:

```ts
/** The first item for each key, as `find` would return it. */
function firstBy<T>(items: readonly T[], key: (item: T) => string) {
  const byKey = new Map<string, T>();
  for (const item of items) {
    const k = key(item);
    if (!byKey.has(k)) byKey.set(k, item);
  }
  return byKey;
}
// Built once, before the loop over the file's rows:
const refs = firstBy(state.refs.filter((r) => r.source === "csv"), (r) => `${r.kind}\n${r.sourceId}`);
const people = firstBy(state.people, (p) => p.id);
// The same for sections, categories and results.
```

## Sources

- Every timing in this note: measured on 2026-12-22 as described above, except the figures credited to the docs.
- Load scenarios, "60 to 90%" and "about 210 queries": [Load tests](../development.md#load-tests).
- The language decision: [ADR 0010](../adr/0010-typescript-backend.md).
- Backup schedule and 14-day default: [deploy.md](../deploy.md) and `compose.yaml`.
- What the tool can check, and its verdicts: `docs/cli.md`, `docs/typescript.md`, `docs/languages.md` and `docs/agents.md` in the 3.2.0 npm package.

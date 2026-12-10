# Backend slice: TypeScript, Effect 4, Laravel Go and Laravel Rust

Checked 2026-12-09. Question (GitHub issue Today20092/school-os#20): what happens when an agent builds the same small slice in each backend candidate from #6? Builds on [2026-12-08-school-platform-backend-stack.md](2026-12-08-school-platform-backend-stack.md) and [2026-12-08-server-frameworks-go-rust.md](2026-12-08-server-frameworks-go-rust.md).

The code is in [`prototypes/backend-slice/`](../../prototypes/backend-slice/). Each folder has a `RESULTS.md` with versions, commands and details.

## Not verified

- **Real Google sign-in.** No candidate was tested against Google. Each one was set up with placeholder credentials and tested with a dev sign-in or the framework's fake provider.
- **Speed and memory.** Each number comes from one run on one Windows PC. All four builds ran at the same time against one shared Postgres, so the requests per second are noisy and only show rough size.
- **Agent reliability.** Each stack was built once, by one agent (Claude Opus 5.5). "Fix iterations" counts that one run. It is not a measure of reliability.
- **Zero sync-engine fit.** Not tested. ADR 0003 already keeps Zero out of v1.
- **Docker image size.** Not measured.
- **Go and Rust test re-runs.** Their build output was deleted to save disk, so only the TypeScript and Effect tests were run a second time (6/6 and 5/5 passed).

## The slice

Every builder made the same slice, using fake data only:

- Seven tables, each with `school_id`, and a seed of 2 schools, each with 1 teacher, 1 class, 5 students and 2 assignments.
- Google sign-in set up, plus a sign-in path for development only.
- A roster read, where a teacher from another school gets 404.
- Saving a grade, with a check that the score is from 0 to the maximum, and an upsert.
- One background job: saving a grade queues a job that writes a "grade posted" notification.
- A typed contract, and tests that run against real PostgreSQL.

## Results

| | TypeScript lean | Effect 4 | Laravel Go | Laravel Rust |
|---|---|---|---|---|
| Versions | Hono 5.0, oRPC 1.17, Drizzle 0.45, pg-boss 12.41, Better Auth 1.7 | effect 4.2.1, @effect/sql-pg 4.2.1, Better Auth 1.7 | go.laravel.com v0.3.0, Go 1.27.5 | laravel-rust 0.3.0, Rust 1.100.1 |
| Whole slice works | Yes, 6 tests | Yes, 5 tests | Yes, 11 tests | Yes, 10 tests |
| Empty folder to green | ~3.6 min, 2 fixes | ~11.5 min, 5 fixes | ~8 min, 0 fixes | ~8 min, 1 fix |
| Cold build | 1.8 s typecheck (install 14 s) | 2.2 s typecheck, no build step (install 14–26 s) | 55 s | 91 s debug, 155 s release |
| Rebuild after a one-line change | ~2 s | ~2 s | 3–5 s | 8–12 s (20 s to rerun tests) |
| Disk while building | 80–177 MB node_modules | 206 MB node_modules | 184 MB modules + 627 MB build cache | 3.7 GB target dir |
| Shipped artefact | 36 KB JS + node_modules | source + node_modules | 55 MB binary | 41 MB binary |
| Memory idle / after 1,000 requests | 220 / 184 MB | 223 / 228 MB | 18 / 33 MB | 19 / 27 MB |
| Requests/sec, local, rough | ~420–500 | ~350–420 | 32–458 (noisy) | 530–615 |
| OpenAPI and TypeScript client types | Yes, from the oRPC contract | Yes, from the HTTP API definition | No | No |
| A wrong column name is caught at | Compile time (Drizzle) | Run time (SQL strings) | Run time, with a clear error | Compile time in queries; run time for a model that doesn't match the table |
| Stability labels | All stable | Core stable; HTTP API, SQL, Postgres driver, Node server and workflow marked unstable | Beta, 7 days old | Pre-1.0, 10 days old |

## What each build showed

- **TypeScript lean** was the fastest to green and the only one where a database rename broke the route at compile time and a contract rename broke the client. Shortcuts: the job is queued just after the grade is saved, not in the same transaction, and school isolation is in app code, not row-level security.
- **Effect 4** works, but every server module beyond the core is still marked unstable. The agent's training data was out of date, and `node_modules/effect/ai-docs` was the reliable source. Better Auth needs the `pg` driver while `@effect/sql-pg` brings its own, so the app runs two connection pools. `@effect/vitest`'s fake clock froze the job worker until it was turned off. The background job is a hand-written Postgres queue, because workflow/cluster is too heavy for one job.
- **Laravel Go** was the most complete "framework" experience: built-in queues, a fake Google provider for tests, CSRF, and docs inside the module that matched the code. It has no OpenAPI or TypeScript type generation, so the React client's types would be written by hand. The skeleton assumes Inertia and React, with no API-only starter.
- **Laravel Rust** gave the same framework experience with stronger compile-time checks on queries, and the fastest, smallest server. It costs slow builds and 3.7 GB of build output for a slice this small. It has no OpenAPI or TypeScript types either, so we would add `utoipa` or `ts-rs`. Its test helper leaves database copies (`lrust_1` to `lrust_9`) behind.

## Follow-up tests

Run 2026-12-09, after the slice. The prototype code for these tests was not committed.

### Can a Go server keep to the contract without shared types?

The Laravel Go server served `core.roster` and `gradebook.setResult` through oRPC's OpenAPI link, and the real Vite app used it. A contract test that parses every response passed all 12 checks. Then each mistake below was made on the Go side only:

| Mistake on the Go side | TypeScript build | Contract test (full parse) | Browser |
|---|---|---|---|
| Rename a field (`familyName` to `lastName`) | missed | caught | People page crashed |
| Send a number as a string | missed | caught | nothing wrong shown |
| Drop a required field | missed | caught (the existing check alone missed it) | nothing wrong shown |
| Add an optional field | missed | missed | harmless |

A check built only from `openapi.json` caught the same mistakes. The oRPC client never checks responses, so wrong data reaches the screens. The Go server repeats the contract by hand in about 75 lines across 3 files; a TypeScript server using `implement(contract)` writes none. Input checks were not tested.

### How little memory does the TypeScript server need?

Production build, one setup at a time, median of 3 runs.

| Setup | Idle MB | After 10k mixed requests MB |
|---|---|---|
| Node, default (Windows / Linux) | 221 / 124 | 253 / 235 |
| Node, 64 MB heap cap (Windows / Linux) | 188 / 123 | 138 / 133, about 2× slower |
| Bun, no code changes (Windows / Linux) | 339 / 129 | 436 / 232 |
| 10 schools, 1 process (Windows / Linux) | 226 / 140 | 234 / 252 |
| 10 schools, 10 processes (Windows) | 2,206 | 1,781 |
| Postgres | about 130 shared, plus 5–12 per school database | |

Live JavaScript objects are about 29 MB; the rest is the Node runtime and spare heap. With default settings the pg-boss worker finished only about 100–180 of 5,000 queued grade jobs per run, and one baseline run had 3 unexplained errors in 33,000 requests.

Update (#87): the real server's worker fetches 50 jobs at a time and fetches again at once while batches come back full (`batchSize: 50`, `burstWhenBatchFull: true`, `pollingIntervalSeconds: 0.5`, one worker per queue). It drained 5,000 queued jobs in about 1.5 s on local Docker Postgres, and added about 5 MB idle and 13 MB at peak, so the worker runs in the server process rather than its own (about 175 MB more).

## Verdict (analysis)

All four can build the slice today. This run supports the 2026-12-08 verdict: **keep TypeScript lean as the default.** It is the only stack that keeps one typed contract from the database to the screen, which ADR 0002 relies on. It was also the quickest for an agent and the cheapest on disk.

- The compiled servers use about a tenth of the memory per process and ship one binary. That matters only with one server per school.
- The follow-up tests show that a contract test that parses every response, not shared types, is what keeps a server in another language honest. One Node process serving many schools makes the memory gap small.
- Laravel Rust is the compiled option to revisit on 2027-06-01 (see ADR 0010 for the triggers). Laravel Go had zero fix iterations and much smaller builds, and stays the fallback. Either needs an OpenAPI or TypeScript type generator, a 1.0 release, SAML and tenancy.
- Effect 4 is not worth it yet. It was the slowest to build and gave no type-safety gain over Drizzle from database to handler, until `@effect/sql` and the HTTP API are stable.

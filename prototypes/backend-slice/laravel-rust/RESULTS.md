# Laravel Rust: backend slice results

Ticket: Today20092/school-os#20. Fake data only.

## Versions

- `laravel-rust` 0.3.0 (crates.io), skeleton from `laravel/rust` branch `0.x` (cloned 2026-12-09, `.git` removed)
- rustc / cargo 1.100.1, edition 2024
- PostgreSQL in Docker (`schoolos-proto-pg`), database `lrust`
- Windows 11, release server on `127.0.0.1:7104`

The skeleton ships an Inertia + React frontend. I removed it (`package.json`, `vite.config.ts`, `resources/`, the Inertia middleware and the welcome page). No Node was needed. The skeleton's `AGENTS.md` and `.agents/skills/` are kept as they came; they still describe the frontend.

## What I built

| Part | Where | Laravel Rust feature used |
| --- | --- | --- |
| Schema: `schools`, `people` (role teacher/student), `class_sections`, `enrolments`, `assignments`, `grades`, `notifications`. Every row has `school_id` | `database/migrations/2026_12_09_000000_create_school_tables.rs`, `src/models/school.rs` | Rust schema-builder migrations compiled into the binary, `#[model]`, `Enum` derive for `Role` |
| Seed: 2 schools, each 1 teacher, 1 class, 5 students, 2 assignments | `database/seeders/mod.rs` | `#[seeder]`, `create!` |
| Google sign-in | `src/http/handlers/social.rs`, `.env` placeholders | `laravel::auth::social` (redirect, state check, profile). Links to an already provisioned person by provider id, then by verified email. Never creates a person (no school is known) |
| Dev sign-in `GET /dev/login/{person}` | `src/routes/dev.rs` | Session guard `auth.login`. Registered only when `APP_DEBUG=true` |
| `GET /classes/{class}/roster` | `src/http/handlers/roster.rs` | `Authenticate` middleware, typed column filters, subquery via `select_column`. Class must match the teacher's `school_id` and `teacher_id`, or 404 |
| `PUT /grades` | `src/http/handlers/grades.rs` | `Valid<T>` input (`min_value(0)`), `invalid!` for score > `max_points`, `update_or_create` on `(assignment_id, student_id)`, school-scoped lookups |
| Job `GradePosted` writes a `notifications` row "grade posted" | `src/jobs/mod.rs` | `#[job]` + `Queueable`, database queue, `queue:work` |
| Tests (10) | `tests/slice.rs`, `tests/api.rs` | `#[laravel::test]`, `refresh_database`, `app.seed`, `acting_as`, `queue::fake`, `social::fake`, `assert_database_has/count`, `assert_invalid` |

## Results

All 10 tests pass against the real Postgres (`cargo test`):

- roster happy path (5 students, names sorted, no password field)
- teacher from school B gets 404 for school A's class
- guest gets 401 (JSON request)
- score 101 and -1 rejected with 422 on `score`, nothing written
- teacher from school B cannot grade school A's assignment (404)
- grade saved twice gives one row (upsert) with the new score; `queue::fake` sees `GradePosted` pushed twice
- without the fake, the sync queue runs the job and a `notifications` row appears
- Google callback (through `social::fake`) links the seeded teacher and gives a working session
- dev sign-in gives a working session

Also checked by hand on the release server: dev sign-in, roster, 404 cross-school, 401 guest, `PUT /grades` with the `X-XSRF-TOKEN` header (200, then 422 for score 188), job row in `jobs`, `queue:work --stop-when-empty` ran `GradePosted` (12 ms) and wrote the notification. `/auth/google/redirect` returns 302 to `accounts.google.com` with the placeholder client id.

**Not tested: real Google OAuth.** It needs a real Google client and a browser. Only the faked provider path is tested.

## Contract (OpenAPI / TypeScript)

No. Neither the framework docs (`docs/*.md` in `laravel/rust-framework`) nor its source mention OpenAPI, and there is no TypeScript type generation for JSON endpoints. The Inertia frontend is typed by hand. For the React client we would add a crate such as `ts-rs` or `utoipa` ourselves and annotate the response structs; my handlers return `serde_json::json!`, so they would need named response structs first.

## Measurements

| Measure | Result |
| --- | --- |
| Wall time, empty folder to all tests green | about 8 min (489 s, includes reading docs and a 98 s first build) |
| Fix iterations | 1 (compile error: `laravel::abort(403)` returns an `Error`, it does not diverge; I used `return Err(..)`). Tests passed on the first run |
| Cold debug build (`cargo build`, empty target dir, incremental off, deps without debug info) | 91 s |
| Cold release build (`cargo build --release`) | 155 s |
| Incremental rebuild after a one-line change in `src/jobs/mod.rs` | 8.4 to 10.2 s with incremental off, 8.8 to 12.3 s with it on (linking dominates) |
| `cargo test` after a code change (rebuild + run) | 20 s; the tests themselves run in 2 to 4 s |
| Target dir, debug (bin only) | 1.9 GB (1.7 GB right after the cold build) |
| Target dir, release | 1.4 GB |
| Target dir, total (debug + tests + release) | 3.7 GB, deleted after measuring |
| Cargo registry growth | about 0.1 GB (2.6 GB to 2.7 GB by `du`, coarse) |
| Release binary | 41 MB (43,172,352 bytes), `laravel-rust-skeleton.exe`, includes migrations |
| Server idle RSS (release, after start) | 18.5 MB |
| RSS after 1,000 roster requests | 26.6 MB; 27.1 MB after 2,000 |
| Roster throughput | 530 to 615 req/s at concurrency 10 (Python `http.client` load script, session in Postgres, 4 queries per request). The Python client is probably the limit; treat this as a floor |
| Mistyped column in a query (`Person::nmae`) | Compile error (`E0599: no associated function or constant named nmae`) |
| Model field that does not match the DB column (`max_pts` vs `max_points`) | Compiles; fails at test time with `column "max_pts" of relation "assignments" does not exist`. Models are not checked against the migrations at compile time |

## What is missing, broken or undocumented

- No OpenAPI or TypeScript generation (see above).
- Model-to-schema mismatches are runtime errors only. Typed columns protect queries, not the model definition itself.
- `refresh_database` creates one database copy per parallel test (`lrust_1` to `lrust_9` here) and keeps them between runs. The DB user needs `CREATEDB`. Copies are rebuilt when app code changes.
- In tests, `QUEUE_CONNECTION=sync` runs jobs inside the request, so the "job ran" test proves the job logic, not the worker. The live `queue:work` run above covers the worker.
- Social login works only on `web` routes (OAuth state lives in the session). `social::redirect` returns 404 if the provider env vars are missing.
- The web group enforces CSRF on `PUT`; a non-browser JSON client must echo the `XSRF-TOKEN` cookie as `X-XSRF-TOKEN`. Tests skip this automatically.
- The dev sign-in route depends on `APP_DEBUG`. If production ever runs with debug on, the route is live. A real build should gate it on `APP_ENV=local` or a feature flag.
- Writing `laravel::abort(404);` without `return` compiles (with a `must_use` warning) and does nothing. Easy to miss.
- The docs are good and ship with the crate (`docs/` in the framework repo), plus agent skills in the skeleton. I found everything I needed there.

## Commands

```sh
# from this folder; Postgres at postgres://postgres:proto@127.0.0.1:55432/lrust (see .env)
export CARGO_TARGET_DIR=<somewhere outside the repo>
cargo test                                   # 10 tests, uses lrust_N copies
cargo run --release -- key:generate -n       # once, writes APP_KEY to .env
cargo run --release -- migrate:fresh --seed -n
cargo run --release -- serve --host 127.0.0.1 --port 7104
cargo run --release -- queue:work            # runs GradePosted jobs

curl -c jar http://127.0.0.1:7104/dev/login/1          # teacher of school A
curl -b jar -H 'accept: application/json' http://127.0.0.1:7104/classes/1/roster
```

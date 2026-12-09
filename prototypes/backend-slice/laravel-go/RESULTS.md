# Laravel Go backend slice: results

Prototype for [#20](https://github.com/Today20092/school-os/issues/20). Throwaway code. Fake data only.

## Versions

- Laravel Go `go.laravel.com v0.3.0` (beta, released 2026-12-08), skeleton `github.com/laravel/go` tag `v0.3.0`.
- Go 1.27.5 windows/amd64 (official zip, extracted into a scratch folder, not installed).
- PostgreSQL in Docker at `127.0.0.1:55432`, database `lgo`. Tests also create `lgo_test_1` beside it (see below).
- Windows 11, measured on the dev machine while three other builders were running.

## What I built

Started from the official skeleton and removed the Inertia/React frontend, the `users` table and the welcome page. About 650 lines of Go that I wrote, including about 175 lines of tests:

| Part | Where | Laravel Go feature used |
| --- | --- | --- |
| Schema: `schools`, `people` (role teacher/student), `class_sections`, `enrolments`, `assignments`, `grades`, `notifications`. Every row has `school_id`. | `database/migrations/2026_12_09_000000_create_school_tables.go` | `schema.Create`, `ForeignID().Constrained()`, `Unique`, built-in `queue.CreateTables`, `session.CreateTable` |
| Seed: 2 schools, each with 1 teacher, 1 class, 5 students and 2 assignments (max 10 and 100 points) | `database/seeders/seeders.go` | seeders, `model.Create` |
| Models + "teaches this class" policy | `models/models.go` | plain structs, `belongs_to_many` through `enrolments`, `auth.Ability` |
| Google sign-in (placeholder credentials) | `handlers/sessions` | `auth/social` (`social.Redirect`, `social.User`), `auth.Login`, session guard |
| Dev-only sign-in `POST /dev/login {"email"}` | `routes/web.go` | registered only when `APP_ENV` is `local` or `testing` |
| `GET /classes/{class}/roster` | `handlers/roster` | `model.FromRoute`, `auth.Authorize`, `model.Related` |
| `PUT /assignments/{assignment}/grades/{student} {"score": n}` | `handlers/grades` | `r.Validate` + `rule.Min`, `web.Invalid`, `model.UpdateOrCreate`, `db.Transaction`, `queue.Dispatch` |
| Job `GradePosted` writes a `notifications` row ("grade posted") | `jobs/jobs.go` | database queue, `queue:work` |
| 11 feature tests | `tests/feature/slice_test.go` | `laraveltest` client, `RefreshDatabase`, `SeedOnce`, `ActingAs`, `queuetest`, `laraveltest.Queue("database")`, `FakeSocial` |

Isolation rule: a class, assignment or student from another school returns **404** (it does not reveal that the record exists). A person in the same school who does not teach the class (for example a student) gets **403**.

## What works

All 11 tests pass against the real Postgres:

- Roster happy path, signing in through the dev route and using the session cookie.
- Teacher from school B asks for school A's roster: 404.
- Student asks for the roster: 403.
- Guest: 401 (JSON request).
- Score 11 on a 10-point assignment, and score -1: 422 with an error on `score`, nothing saved.
- Grade saved, then saved again: one row with the new score (upsert), `school_id` set, two jobs queued.
- Teacher from school B grades school A's assignment: 404, nothing saved.
- Job really ran: the test uses the real `database` queue, checks the job is in `jobs` and no notification exists yet, runs `queue:work --stop-when-empty`, then checks the `notifications` row.
- Google login, with the framework's fake provider: a provisioned person signs in and their `google_id` is stored. An unknown Google account gets 403.

The running server also worked: dev login, `/me` and roster over HTTP, and a `PUT` without a CSRF token was refused with `403 X-CSRF-Error: token-mismatch`.

## What does not work, or was not tested

- **Real Google OAuth was not tested.** It needs a real client ID, secret and redirect URI. The tests use `client.FakeSocial`, which skips Google and the OAuth state check. I did not call `/auth/google/redirect` against the running server.
- **No OpenAPI and no TypeScript type generation.** I searched the v0.3.0 source and its bundled docs: there is no `openapi` or `swagger` code and no command that emits `.d.ts` files. The research finding holds. For a React client you would need a third-party Go-to-TS tool such as `tygo` (not tried) or hand-written types.
- Session auth on JSON endpoints means the React client must send the CSRF token (`X-XSRF-TOKEN` from the `XSRF-TOKEN` cookie) on every write over plain HTTP. Bearer-token ("stateless") auth exists but I did not try it.
- I used `UpdateOrCreate` (a SELECT, then an INSERT or UPDATE, with a unique index as a guard) rather than the single-statement `model.Upsert`, because `Upsert` does not return the row's ID, and the job needs it.

## Measurements

| Measure | Result |
| --- | --- |
| Wall time from empty folder to all tests green | **About 8 minutes** (461 s). This includes reading the docs, downloading Go and the modules, and writing the code. |
| Fix iterations | **0**: `go vet` was clean on the first build and all tests passed on the first run. |
| Module download (`go mod download`) | 5.5 s |
| Cold build (`go clean -cache`, then `go build`) | **55 s** |
| Incremental rebuild after a one-line change in `jobs/` | **3.3 to 4.7 s** typical (3 runs). The first one took 13 s, probably antivirus scanning the new 55 MB binary. |
| Test run (`go test -count=1 ./tests/feature`, warm) | 0.9 s for 11 tests. The first run also builds the `lgo_test_1` copy. |
| Module cache | 184 MB |
| Build cache (after the builds and test runs) | 627 MB |
| Binary size (`go build`, no flags) | 55.2 MB (52.7 MiB) |
| Server idle memory after start | 18.2 MB working set (48.9 MB private) |
| Memory after 1,000 roster requests | 32.8 MB working set (64.7 MB private). After 5,300 requests: 34.9 MB. |
| Requests per second (roster, session cookie, 10 concurrent, Node `fetch` client) | **Very noisy: 32 to 458 req/s** over 5 runs (32, 264, 62, 355, 458). With 1 connection: 55 req/s (18 ms per request). Each request reads the session from Postgres, loads the person, the class and the roster. The Docker Postgres was shared with three other builders, so treat these numbers as rough. |
| Type safety: a mistyped Go field (`f.Scor`, `grade.StudentId`) | **Compile error.** The `validation.For(f, rule.Field(&f.Score, ...))` pattern means a misspelled form field fails to compile. |
| Type safety: a mistyped column string (`WhereEq("class_sectoin_id", ...)`) | **Compiles.** It fails at run time, before any SQL is sent: the ORM panics with `model: Enrolment has no column "class_sectoin_id": its columns are ...`. The request returns 500 and 2 tests failed. Column names in queries and `db.Values` are plain strings. |

## Beta notes: missing, broken or undocumented

- Nothing was broken in this slice. The docs ship inside the module (`go list -m -f '{{.Dir}}/docs' go.laravel.com`), match the code, and every API I used worked as documented.
- The skeleton assumes Node: `package.json`, Vite, Inertia and React. Removing them for an API-only server was easy (delete `resources/`, `public/` and the Inertia middleware), but there is no documented "API only" starter.
- `laravel` CLI installer not used. `go run . <command>` works for `key:generate`, `migrate:fresh --seed` and `route:list`.
- Tests do not use `DATABASE_URL` itself. They create numbered copies beside it (`lgo_test_1`, ...), so the database user needs `CREATEDB`. Those copies stay on the server between runs.
- Tests pass the CSRF check without a token, but the real server does not. A client bug here would only show up against a running server.
- Each test runs inside a transaction that is never committed. The docs warn that a worker you start yourself cannot see those rows. `client.Command("queue:work ...")` inside the test works.

## How to run

Needs Go 1.27 or newer and a Postgres the `DATABASE_URL` user can create databases on.

```sh
cd prototypes/backend-slice/laravel-go
cp .env.example .env          # set DATABASE_URL if different
go run . key:generate
go run . migrate:fresh --seed
go test ./...                 # 11 feature tests against Postgres
go run .                      # serves http://127.0.0.1:7103
go run . queue:work           # in a second terminal, runs GradePosted jobs

# sign in (dev only) and read a roster
curl -c jar -H 'content-type: application/json' -d '{"email":"teacher@a.test"}' http://127.0.0.1:7103/dev/login
curl -b jar -H 'accept: application/json' http://127.0.0.1:7103/classes/1/roster
```

Seeded logins: `teacher@a.test`, `teacher@b.test`, `student1@a.test` to `student5@b.test` (all fake).

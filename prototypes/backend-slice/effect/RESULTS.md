# Backend slice: Effect 4 (ticket #20)

A throwaway prototype. Fake data only. It is not production code.

## Versions

| Package | Version | Stability label in the source |
|---|---|---|
| `effect` (core: `Effect`, `Layer`, `Schema`, `Schedule`) | 4.2.1 | mostly `stable`. Some `Schema` APIs are `unstable` or `experimental` |
| `effect/http`, `effect/http-api` (HttpRouter, HttpApi, HttpApiBuilder, HttpApiClient, OpenApi) | 4.2.1 | **`unstable`** |
| `effect/sql` (SqlClient, SqlSchema, Migrator) | 4.2.1 | **`unstable`** |
| `effect/workflow`, `effect/cluster` | 4.2.1 | **`unstable`** (not used) |
| `@effect/sql-pg` (PgClient, PgMigrator) | 4.2.1 | **`unstable`** |
| `@effect/platform-node` (NodeHttpServer, NodeRuntime, NodeServices) | 4.2.1 | **`unstable`** |
| `@effect/vitest` | 4.2.1 | n/a |
| `better-auth` (+ `pg` 8, its required driver) | 1.7.30 | n/a |
| Node / pnpm / TypeScript / Vitest | 26.13 / 11.21 / 7.0.2 (native) / 5.1.2 | n/a |

In Effect 4, HTTP, SQL, workflow and cluster ship inside the single `effect` package as subpaths (`effect/http-api`, `effect/sql`, ...). They are no longer separate `@effect/platform` or `@effect/sql` packages. Every module this slice needs outside the core is labelled `@stability unstable`.

## What works (all 5 tests green against real Postgres)

- **Schema and migration** (`src/db.ts`): school, person (teacher/student), class_section, enrolment, assignment, grade, notification, job. Every table has `school_id`. Migrations run through `PgMigrator.fromRecord`.
- **Seed** (`src/seed.ts`): resets the schema, runs Better Auth's own migrations, then creates 2 schools. Each school gets 1 teacher (also a Better Auth user), 1 class, 5 students and 2 assignments (max 10 and max 100 points).
- **Sign-in** (`src/auth.ts`): Better Auth with the Google provider set up from placeholder env values (`GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`). The dev-only sign-in path is Better Auth email+password, turned on only when `NODE_ENV !== "production"`. The `bearer` plugin returns a session token in `set-auth-token`. Better Auth's handler is mounted at `/api/auth/*` as a raw route on the Effect router. **Real Google OAuth was not tested.** It needs real credentials and a browser redirect.
- **Auth middleware**: `HttpApiMiddleware` with `HttpApiSecurity.bearer` calls `auth.api.getSession`, maps the Better Auth user to a teacher `person` row, and provides `CurrentTeacher { personId, schoolId }`.
- **GET `/classes/:classId/roster`**: scoped by school and teacher. Another school's class returns 404 (it looks the same as a missing class).
- **PUT `/grades`**: Effect Schema rejects a negative score (400). A score above `max_points` gives a typed `ScoreOutOfRange` (422). An assignment from another school or class, or a student who is not enrolled, gives 404. The upsert uses `on conflict`.
- **Background job**: a Postgres-backed queue drained by an Effect fiber. It does **not** use effect/workflow or cluster. The grade upsert and the `job` insert commit in one transaction (an outbox). A `Layer.effectDiscard` + `Effect.forkScoped` fiber polls every 200 ms with `for update skip locked`, decodes each payload with Schema, and writes the `notification` row. The test waits for the notification.
- **Typed contract**: `src/api.ts` is the single `HttpApi` definition. The server serves `/openapi.json`. `pnpm openapi` writes `openapi.json` (OpenAPI 3.1, bearer security scheme). `src/client.ts` builds a typed client with `HttpApiClient.make(Api)`, and the tests use it. Errors come back as tagged values (`err._tag === "NotFound"`).

## What doesn't work, or what I had to work around

- **Two Postgres drivers.** `@effect/sql-pg` 4 has its own wire protocol, while Better Auth needs node-postgres (`pg`). That means two pools on one database, and auth runs outside Effect (`Effect.tryPromise`).
- **No compile-time link between the DB and the code.** Queries are tagged SQL strings. Rows are checked at runtime by the `SqlSchema` result schemas. (`Model.Class` and `SqlModel.makeRepository` exist, but they cover single-table CRUD, not these joins, and they are also `unstable`.)
- **effect/workflow or cluster was not used.** Durable workflows need the cluster runtime with `SqlMessageStorage`/runners, which is too much for one job and all `unstable`. I hand-wrote the queue instead (about 25 lines). The shortcut has no retry/backoff and no dead-letter queue.
- `sql.unsafe` cannot run a multi-statement DDL string, because sql-pg uses prepared statements. I split the DDL on `;`.
- **@effect/vitest gotcha.** `layer()` provides `TestClock` by default, so the worker's `Schedule.spaced` never fired and the test hung. Fix: `layer(..., { excludeTestServices: true })`. In layer blocks, `it.live` does not exist.
- AI training data is stale for Effect 4. The best source was the `ai-docs/` folder and `AGENTS.md` that ship inside `node_modules/effect`. I did not need Context7 for Effect. I used it for Better Auth.

## Measurements

| Metric | Result |
|---|---|
| Wall time, empty folder to all tests green | ~11.5 min (09:47:25 to 09:58:53, agent time, including reading the docs) |
| Fix iterations | 5 (2 type errors on the first `tsc`. Multi-statement DDL rejected. Worker layer rewire, which was not the cause. TestClock froze the worker. `it.live` does not exist in a layer block) |
| Install, `node_modules` deleted, pnpm store warm | 14.4 s (first install with a cold store: ~26 s) |
| Typecheck (`tsc --noEmit`, TS 7 native) | 2.2 s |
| Build | none. Node 26 runs the `.ts` files directly (type stripping), so there is no build output |
| `node_modules` size | 206 MB on disk (176 MB apparent). `effect` alone is 85 MB. platform-node pulls in `@redis/client` (12 MB) |
| Build output size | 0 (no build step). `openapi.json` is 8 KB |
| Server RSS, idle after start | 223 MB (an empty Node 26 process on this machine: 65 MB) |
| Server RSS after 1,000 roster requests | 228 MB. After 2,000: 236 MB |
| Throughput (roster, 10 concurrent, local, each request does a Better Auth session lookup + 2 queries) | 348 req/s on the first run, 422 req/s on the second |
| Code size | 515 lines of TS (src + test) |

### Type safety from DB to client (tried, then reverted)

- **Rename the DB column** `person.full_name` to `display_name` in the migration: `tsc` **passes**. The tests then fail at runtime (`column "full_name" ... does not exist`). **The handler does not break at compile time.**
- **Rename the contract field** `Student.full_name` in `src/api.ts`: the client code that reads `roster.students[0].full_name` **fails to compile**. The handler still compiles, because the SQL row is checked against the schema only at runtime.
- So the link from the API contract to the client is fully typed. The link from the DB to the handler is checked only at runtime, by Schema.

## Commands

```sh
pnpm install
pnpm seed        # reset DB + Better Auth tables + fake data (DATABASE_URL defaults to postgres://postgres:proto@127.0.0.1:55432/effect)
pnpm start       # http://127.0.0.1:7102  (openapi at /openapi.json, auth at /api/auth/*)
pnpm test        # re-seeds, starts the server on :7112 in-process, runs the 5 tests
pnpm typecheck
pnpm openapi     # writes openapi.json
```

Get a dev session: `POST /api/auth/sign-in/email` with `{"email":"teacher1@school1.example.test","password":"dev-password-123"}` and an `Origin` header. Then send the `set-auth-token` response header as `Authorization: Bearer <token>`.

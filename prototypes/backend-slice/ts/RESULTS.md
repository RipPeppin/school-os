# Backend slice: TypeScript lean (Hono + oRPC + Zod + Drizzle + pg-boss + Better Auth)

Prototype for Today20092/school-os#20. Fake data only.

## Versions

Node 26.13.1, pnpm 11.21.0, TypeScript 7.0.2 (native `tsc`), hono 5.0.0, @hono/node-server 2.1.11, @orpc/* 1.17.3, zod 4.6.7, drizzle-orm 0.45.4, drizzle-kit 0.31.11, pg 8.23.1, pg-boss 12.41.0, better-auth 1.7.30, vitest 5.1.2, tsx 4.23.15, autocannon 9.0.0. PostgreSQL in Docker (`schoolos-proto-pg`).

## What works

- **Schema and migration** (`src/db/schema.ts`, `drizzle/0000_*.sql`): school, person (role enum teacher/student), class_section, enrolment, assignment, grade, notification. Every app row carries `school_id`. Unique constraints on (class, student) and (assignment, student).
- **Seed** (`src/seed.ts`): 2 schools, each with 1 teacher (a Better Auth user), 1 class, 5 students and 2 assignments. It truncates first, so you can run it again.
- **Sign-in** (`src/auth.ts`): Better Auth with a Drizzle adapter. The Google provider reads `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (placeholders by default). Email and password sign-in is on only when `NODE_ENV !== "production"`, as the dev and test path. **Real Google OAuth was not tested** (no client, no browser flow).
- **Roster**: `GET /v1/classes/{classId}/roster`. The teacher must teach the class, and the query is scoped by the teacher's `school_id`. A teacher from another school gets 404, so the class's existence does not leak.
- **Save grade**: `PUT /v1/grades`. Zod checks `score >= 0`. The handler checks `score <= max_points` (400), and that the assignment is in the teacher's school and class and the student is enrolled in it (404 otherwise). It upserts on (assignment, student).
- **Background job**: saving a grade sends a pg-boss `grade-posted` job. The worker inserts a `notification` row for the student.
- **Typed contract**: oRPC procedures are served both as RPC (`/rpc/*`, used by the typed client in `src/client.ts`) and as REST (`/v1/*`). `pnpm openapi` writes `openapi.json` (OpenAPI 3.1.1) from the same router.
- **Tests** (`test/slice.test.ts`, 6 tests, real Postgres, about 4 s): roster happy path through the typed client, unauthenticated gets 401, cross-school roster gets 404, cross-school grade gets 404, bad scores (11 of 10, and -1) get 400, grade upsert plus the notification written by the job (polled).

## What doesn't, and shortcuts

- Google OAuth is configured but not exercised.
- The job is sent after the grade insert, not in the same transaction. pg-boss `send({ db })` could join the transaction. This is marked in the code.
- The Better Auth tables are hand-written in `schema.ts` from its core schema (I did not run the `@better-auth/cli generate` step). They worked first time.
- Authorisation is in application code (`where school_id = ...`). There is no Postgres RLS.
- Each roster request runs about 5 queries (Better Auth session lookup, teacher, class, students). There is no caching.
- The dev secret falls back to a constant when `BETTER_AUTH_SECRET` is unset.

## Quirks

- pnpm 11 blocks dependency build scripts and asks you to approve them. esbuild's postinstall is not needed (tsx works without it), so `pnpm-workspace.yaml` sets `allowBuilds: esbuild: false`.
- TypeScript 7 did not infer `rootDir` from the build `include`, so the output went to `dist/src/`. Fixed by setting `rootDir: "src"` in `tsconfig.build.json`.
- Better Auth and the OpenAPI handler both want `/api`, so REST lives at `/v1` and auth at `/api/auth/*`.
- In pg-boss v12, `work()` handlers receive a `Job[]` batch and the class is a named export (`import { PgBoss }`).

## Measurements

| Metric | Result |
|---|---|
| Wall time, empty folder to all tests green | about 3.6 min (217 s, including docs lookups and install) |
| Fix iterations | 2 (test `fetch` return type; build `rootDir`). Tests passed on their first run. |
| Cold `pnpm install --frozen-lockfile` (node_modules deleted, pnpm store warm) | 14.3 s. A first install with an empty store took about 25 s over two `pnpm add` calls. |
| Typecheck (`tsc --noEmit`) | 1.8 s |
| Build (`tsc -p tsconfig.build.json`) | 1.8 s |
| node_modules size | 177 MB (`du`; pnpm hard links from the store) |
| Build output (`dist`) | 36 KB (deleted after measuring) |
| Server idle memory | 220 MB working set, 210 MB private (bare `node` is 65 MB RSS) |
| After 1,000 roster requests | 184 MB working set (GC ran; no growth) |
| Throughput, roster with auth, 10 connections | about 500 req/s over 1,000 requests (p50 18 ms, p99 31 ms); 416 req/s over a 10 s run (p50 22 ms, p99 43 ms); 0 errors |
| Rename a DB column to a client compile error | Yes for the route; the client is protected by the contract (see below) |

**Type-safety check (done, then reverted).** I renamed `person.name` to `person.fullName` in the Drizzle schema. `tsc` failed in `router.ts` (2 errors) and `seed.ts` (2 errors). When I changed the route to return `fullName` without updating the declared Zod `.output`, the route failed too. When I also renamed the field in the output schema, the client call site in the test (`r.students[0].name`) failed with TS2339. So types run DB, then route, then contract, then client. The declared output schema stops a DB-only rename from reaching clients, which is what we want. If you change only the physical column (`text("full_name")` with the TS key unchanged), nothing breaks and drizzle-kit writes the migration.

Memory and throughput were measured on a Windows 11 desktop, with Postgres in Docker on the same machine. Treat them as rough.

## Commands

```sh
pnpm install
pnpm migrate            # apply drizzle/ migrations (pnpm db:generate after schema edits)
pnpm seed
pnpm test               # Vitest against postgres://postgres:proto@127.0.0.1:55432/ts
pnpm openapi            # writes openapi.json
pnpm typecheck
pnpm build && pnpm start          # server on :7101 (or pnpm dev)
node scripts/bench.mjs            # with the server running: 1,000 roster requests
```

Set `DATABASE_URL` to use another database.

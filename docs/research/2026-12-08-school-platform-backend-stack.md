# Backend language, framework and data layer for the school platform

Checked 2026-12-08. Question: what language, framework, database and job/real-time setup should the planned open-source school platform (LMS + SIS in one, modular, self-hostable, optionally multi-tenant, written and maintained by AI coding agents) use, and where does Effect fit?

Builds on [2026-11-30-platform-technology-options.md](2026-11-30-platform-technology-options.md) (Caddy, Docker Compose, restic, Google Workspace as identity provider) and [2026-12-08-canvas-lms-features.md](2026-12-08-canvas-lms-features.md) (Canvas feature scope and its Rails/PostgreSQL/Redis stack). Facts there are linked, not repeated.

## Not verified

- **Why Canvas (2008–2011) chose Rails.** I found no first-party Instructure statement. Canvas is Rails ([canvas-lms features file](2026-12-08-canvas-lms-features.md)); the reason is not sourced here.
- **The "94% of LLM compilation errors are type-check failures" figure.** GitHub's Octoverse post attributes it to arXiv 2504.09246. I read that paper's abstract, which does not state the number; I did not check the paper body.
- **Per-language LLM results beyond what is quoted.** I read the SWE-bench Multilingual summary and the MultiPL-E and AutoCodeBench abstracts, not their full tables. No benchmark I read covers Elixir, C# or Python against TypeScript on realistic, multi-file web-app work.
- **Effect learning curve and verbosity for agents.** No controlled study found. Points below come from the Effect team's own advice and from reading the API, so they are analysis.
- **Whether Drizzle's Effect driver targets Effect 4.** The Drizzle page uses `@effect/sql-pg`, which now ships 4.x on `latest`, but the page does not name an Effect major version.
- **Effect's 43.9M weekly downloads** include transitive installs (other tools that depend on Effect). npm counts do not separate direct use.
- **Go, Rust, C#, Python and Ruby library coverage** for LTI 1.3 platform side, SAML, PDF and iCal was not checked library by library. Only the TypeScript libraries listed below were checked (npm registry metadata).
- **Load numbers.** No benchmark of Node vs Go vs Elixir for this workload was run or read.

## Answer

- **Language:** TypeScript on Node.js, for front end and back end. Public benchmarks do not show a clear winner in LLM correctness among mainstream languages, but TypeScript gives the largest training corpus on GitHub, static types that catch most LLM mistakes at compile time, one language across the stack, and a fast type checker (TypeScript 7, native).
- **Effect:** use it **for the backend core** (domain services, data access, jobs) only if the team accepts that its HTTP, SQL, RPC, workflow and cluster modules are still marked `@stability unstable` in Effect 4.2.1. Otherwise start with plain TypeScript and adopt `effect/Schema` and typed errors later. My verdict: **not for the whole stack now; plain TS backend first, Effect a reasonable later step for the core domain once those modules are stable.**
- **Database:** PostgreSQL for both the single-school install and the multi-tenant host. One shared database with a `school_id` column on every tenant table, enforced by PostgreSQL row-level security. SQLite is a fine single-school option on paper but forces two code paths.
- **Query layer:** Drizzle ORM (schema in TS, `drizzle-kit` migrations, RLS policies in the schema), with Kysely as the runner-up.
- **Jobs and real-time:** pg-boss or Graphile Worker on the same PostgreSQL; Server-Sent Events for notifications, WebSockets only for chat; PostgreSQL `LISTEN/NOTIFY` to fan out between processes. No Redis.
- **Shape:** a modular monolith, one deployable, with enforced module boundaries.

## Sources

- GitHub Octoverse 2025, TypeScript #1: https://github.blog/news-insights/octoverse/octoverse-a-new-developer-joins-github-every-second-as-ai-leads-typescript-to-1/
- Type-constrained code generation (Mündler et al., PLDI 2025): https://arxiv.org/abs/2504.09246
- MultiPL-E: https://arxiv.org/abs/2208.08227
- SWE-bench Multilingual: https://www.swebench.com/multilingual.html
- Aider polyglot benchmark: https://aider.chat/2024/12/21/polyglot.html
- AutoCodeBench: https://arxiv.org/abs/2508.09101
- TypeScript 7.0 announcement: https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/
- Node.js TypeScript (type stripping): https://nodejs.org/api/typescript.html ; release index https://nodejs.org/dist/index.json
- Elixir gradual set-theoretic types (v1.20.5): https://hexdocs.pm/elixir/gradual-set-theoretic-types.html
- Phoenix: https://www.phoenixframework.org/ ; Oban: https://hexdocs.pm/oban/Oban.html
- Effect 4.0 release post: https://effect.website/blog/releases/effect/40/
- Effect agent guidance: https://effect.website/blog/the-one-weird-git-trick-that-makes-coding-agents-more-effect-ive/
- Effect source (v4 on `main`, `LLMS.md`, `packages/effect/src/*`): https://github.com/Effect-TS/effect
- Effect docs MCP server (Tim Smart): https://github.com/tim-smart/effect-mcp
- npm registry (versions, dates, licences): https://registry.npmjs.org/ ; npm downloads API: https://api.npmjs.org/downloads/point/last-week/
- Hono streaming helper: https://hono.dev/docs/helpers/streaming ; WebSocket helper: https://hono.dev/docs/helpers/websocket
- oRPC: https://orpc.dev/ ; https://orpc.dev/docs/getting-started
- Drizzle RLS: https://orm.drizzle.team/docs/rls (source `src/content/docs/pg/rls.mdx` in https://github.com/drizzle-team/drizzle-orm-docs)
- Drizzle Effect Postgres and Effect Schema: `src/content/docs/pg/connect-effect-postgres.mdx`, `src/content/docs/effect-schema.mdx` in https://github.com/drizzle-team/drizzle-orm-docs
- Drizzle agent setup (skill + Drizzle Kit MCP): `src/content/docs/agents.mdx` in the same repo
- Kysely migrations: https://kysely.dev/docs/migrations
- PostgreSQL row security: https://www.postgresql.org/docs/current/ddl-rowsecurity.html
- PostgreSQL NOTIFY: https://www.postgresql.org/docs/current/sql-notify.html
- PostgreSQL versioning: https://www.postgresql.org/support/versioning/
- SQLite "Appropriate uses": https://www.sqlite.org/whentouse.html
- Litestream: https://litestream.io/
- Turso Multi-DB Schemas (deprecated): https://docs.turso.tech/features/multi-db-schemas
- pg-boss README: https://github.com/timgit/pg-boss
- Graphile Worker: https://worker.graphile.org/
- Better Auth SSO plugin: https://www.better-auth.com/docs/plugins/sso ; organization plugin: https://www.better-auth.com/docs/plugins/organization
- Shopify, "Under Deconstruction: The State of Shopify's Monolith": https://shopify.engineering/shopify-monolith
- Martin Fowler, "Monolith First": https://martinfowler.com/bliki/MonolithFirst.html

## 1. Language

### Evidence on LLM correctness by language

- **No benchmark shows one mainstream language clearly beating the others for agent-written web apps.**
  - MultiPL-E translated HumanEval and MBPP to 18 languages and found Codex "matches or even exceeds its performance on Python for several other languages", and that language frequency affects results. https://arxiv.org/abs/2208.08227
  - SWE-bench Multilingual (300 real GitHub issues in C, C++, Go, Java, JavaScript, TypeScript, PHP, Ruby, Rust): resolution rate varies by language, "with Rust having the highest resolution rate and C/C++ the lowest"; the author cautions the dataset may simply hold harder tasks in some languages. https://www.swebench.com/multilingual.html
  - Aider's polyglot benchmark covers C++, Go, Java, JavaScript, Python and Rust (Exercism exercises), not TypeScript, Elixir or C#. https://aider.chat/2024/12/21/polyglot.html
  - AutoCodeBench has 3,920 problems spread evenly across 20 languages and reports that top models still struggle; per-language results not read. https://arxiv.org/abs/2508.09101
- **Static types catch LLM mistakes early.** Mündler et al. say LLMs "frequently generate code with typing errors"; type-constrained decoding for TypeScript "reduces compilation errors by more than half and significantly increases functional correctness". https://arxiv.org/abs/2504.09246 GitHub's Octoverse post cites this study as finding 94% of LLM compilation errors were type-check failures (figure not confirmed in the paper, see Not verified).
- **Corpus size.** TypeScript became the most used language on GitHub by contributors in August 2025, passing Python and JavaScript; GitHub links the rise to typed languages making "agent-assisted coding more reliable in production". https://github.blog/news-insights/octoverse/octoverse-a-new-developer-joins-github-every-second-as-ai-leads-typescript-to-1/

### Checks speed

- TypeScript 7.0 (released, npm `typescript@7.0.2`, 2026-07-08) is "a 10x faster native port of TypeScript". https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/ , https://registry.npmjs.org/typescript
- Node.js runs `.ts` files directly; "Type stripping is now stable". Current LTS line on 2026-12-08: v26.14.0. https://nodejs.org/api/typescript.html , https://nodejs.org/dist/index.json

### Comparison (analysis, with sourced facts marked)

| Language | Agent reliability | Type safety | One language front+back | Domain libraries | Runtime / ops |
|---|---|---|---|---|---|
| **TypeScript (Node)** | Largest GitHub corpus (Octoverse) | Strong static types, fast checker (TS 7) | Yes | Checked below: OIDC, SAML, LTI tool side, PDF, email, Stripe, iCal | One process, modest RAM; Node LTS |
| Go | Good (in SWE-bench Multilingual, Aider) | Static, simple | No (needs TS front end) | Fewer turnkey LMS-domain libraries (not checked) | Single binary: easiest self-host |
| Rust | Highest in SWE-bench Multilingual sample | Strongest | No | Thin for this domain (not checked) | Single binary; slow compiles |
| Elixir/Phoenix | Not in the benchmarks read | Gradual, inference-only today: "User provided type signatures are planned for future releases" (https://hexdocs.pm/elixir/gradual-set-theoretic-types.html) | LiveView does UI server-side (https://www.phoenixframework.org/) | Oban jobs on PostgreSQL/SQLite (https://hexdocs.pm/oban/Oban.html) | BEAM is excellent for real-time |
| Rails | In SWE-bench Multilingual (Ruby) | Dynamic | Partly (Hotwire) | Mature; Canvas itself | Heavier footprint: Canvas recommends 8 GB RAM ([canvas file](2026-12-08-canvas-lms-features.md)) |
| Python/Django | Strong on Python-only benchmarks | Optional typing | No | Mature | Moderate |
| C#/.NET | Not in the benchmarks read | Strong static | Blazor exists; not checked | Mature enterprise libs | Good; not checked |

**TypeScript domain libraries checked (npm registry, 2026-12-08):** `openid-client` 6.9.1 (MIT), `@node-saml/node-saml` 5.2.0 (MIT), `jose` 6.3.1 (MIT), `better-auth` 1.7.30 (MIT; its SSO plugin connects "each organization to its own OIDC or SAML 2.0 identity provider", https://www.better-auth.com/docs/plugins/sso), `ltijs` 7.0.7 (Apache-2.0, "turn your web application into a LTI 1.3 Learning Tool", so **tool side only**; the platform side an LMS needs would be custom on `jose`), `nodemailer` 10.6.4 (MIT-0), `stripe` 23.3.0 (MIT), `ical-generator` 11.1.4 (MIT), `pdfmake` 0.3.16 (MIT), `@react-pdf/renderer` 4.9.2 (MIT), `playwright` 1.65.2 (Apache-2.0, for HTML-to-PDF report cards). https://registry.npmjs.org/

## 2. Effect

### What it is now

- **Effect 4.0 is released and stable on npm.** `effect@latest` is 4.2.1 (2026-12-06); 3.22.6 is tagged `prev`. https://registry.npmjs.org/effect
- 4.0 was "rebuilt from the ground up"; the team's own figures: minimal bundle 35.6 kB (3.x) → 7.1 kB (4.x) gzipped, 6.4× task throughput, 86% less memory per fiber. The core has zero runtime dependencies, and packages "release in lockstep". https://effect.website/blog/releases/effect/40/
- **Long-term support:** 4.x gets bug fixes until September 2029 (or one year after 5.0) and security fixes until September 2029 (or two years after 5.0), whichever is later. Same post.
- **What it gives:** "typed errors, dependency injection, resource management, structured concurrency, and observability", plus "durable workflows and clustering". Same post. In v4 the `effect` package itself exports `http`, `http-api`, `rpc`, `sql`, `schema`, `workflow`, `cluster`, `ai`, `cli` and more; SQL drivers include `pg`, `pglite`, `sqlite-node`, `libsql`, `d1`, `mysql2`, `mssql`. https://github.com/Effect-TS/effect (`packages/effect/package.json`, `packages/sql/`)
- **Stability caveat (important):** in the 4.2.1 source, every API in `sql/SqlClient.ts`, `http/HttpRouter.ts`, `http-api/HttpApi.ts`, `rpc/Rpc.ts`, `workflow/Workflow.ts` and `cluster/Sharding.ts` is tagged `@stability unstable`. `Layer.ts` is all `stable`; `Schema.ts` is mostly `stable` (464 stable, 193 unstable, 48 experimental tags). https://github.com/Effect-TS/effect/tree/main/packages/effect/src The release post says such modules "may change in minor or patch releases". https://effect.website/blog/releases/effect/40/
- **Adoption:** the team reports 43.9M weekly downloads in the week of 2026-09-21 and production use "at companies of all sizes". https://effect.website/blog/releases/effect/40/ npm reports 62.2M for 2026-12-01 to 12-07 (transitive installs included). https://api.npmjs.org/downloads/point/last-week/effect Repo: about 17.9k GitHub stars (`gh api`, 2026-12-08).

### Agent-friendliness

- The repo ships `LLMS.md` (22 KB of agent-facing rules, e.g. "Prefer `Effect.gen`… `Effect.fn("name")`") and an `ai-docs` folder. https://github.com/Effect-TS/effect
- The Effect team's own advice is that agents "are substantially less effective when working from documentation written for humans" and should get the Effect source vendored as a git subtree, and read `LLMS.md` "before writing any Effect code". https://effect.website/blog/the-one-weird-git-trick-that-makes-coding-agents-more-effect-ive/ This is honest, and also a signal: agents do not write idiomatic Effect from training data alone, and v4 is newer than most model training data.
- A community MCP server for Effect docs exists, by core contributor Tim Smart (`docker run timsmart/effect-mcp`); last push 2026-02-24, so it may predate v4. https://github.com/tim-smart/effect-mcp
- The `effect/ai` module can build MCP servers (different thing). https://github.com/Effect-TS/effect/blob/main/packages/effect/MCP.md

### Plain-TS stack on the same axes

- **Hono** 5.0.0 (released 2026-12-08), 122.9M weekly downloads; SSE via `streamSSE` and WebSockets on Node through `@hono/node-server`. https://registry.npmjs.org/hono , https://hono.dev/docs/helpers/streaming , https://hono.dev/docs/helpers/websocket
- **oRPC** 1.17.3 turns one procedure definition into "a fully typed client, a REST API with an OpenAPI document, MCP tools for AI agents, and typed realtime streams", with typed errors; works with Zod, Valibot or ArkType. https://orpc.dev/ , https://orpc.dev/docs/getting-started (v2 is in beta per the same page.) tRPC 11.36.8 is the older alternative without built-in OpenAPI. https://registry.npmjs.org/@trpc/server
- **Zod** 4.6.7, 477M weekly downloads. https://registry.npmjs.org/zod
- **Drizzle** ships an agent skill and a project-local Drizzle Kit MCP server (targets the `@rc` packages). Drizzle docs repo `agents.mdx`.

| Axis | Effect 4 | Hono + oRPC + Zod + Drizzle |
|---|---|---|
| Typed errors | Built in, in the type signature | oRPC typed errors at the API edge; inside, plain `throw` or a Result type by convention |
| Dependency injection | Layers and services; tests swap layers | Plain function arguments or a small context object |
| Validation | `effect/Schema` (mostly stable) | Zod |
| HTTP / RPC / OpenAPI | `http-api`, `rpc` (unstable) | Hono, oRPC (stable 1.x) |
| SQL | `effect/sql` (unstable) or Drizzle's Effect driver (Drizzle 1.0 rc) | Drizzle 0.45 stable / 1.0 rc |
| Jobs / workflows | `workflow`, `cluster` (unstable) | pg-boss / Graphile Worker (stable) |
| Agent writing reliability | Needs vendored source + `LLMS.md`; newer than most training data | Very common patterns, large corpus |
| Lock-in | High: every function signature becomes `Effect<A, E, R>` | Low: each library replaceable |
| Verbosity | `Effect.gen`/`yield*` style, more ceremony per function (analysis) | Ordinary async/await |
| Bundle | 7.1 kB minimal in v4 (team figure) | Not compared |

### Verdict on Effect (analysis)

The things Effect gives (typed errors, DI, resource safety, durable workflows) suit a large agent-maintained backend: errors in the type signature are exactly the kind of check agents benefit from. But today its server-side modules (HTTP, SQL, RPC, workflow, cluster) are `unstable`, agents need extra scaffolding to write it well, and choosing it touches every function signature. **Do not build the whole system on Effect now.** Start plain TS, keep module seams clean, and reassess for the **core domain and jobs** when `effect/sql`, `http-api` and `workflow` reach `stable`. Using `effect/Schema` instead of Zod is a low-risk middle step if wanted, since it is mostly stable and Drizzle can generate Effect schemas (Drizzle docs `effect-schema.mdx`, from `drizzle-orm@1.0.0-beta.15`).

## 3. Database

### PostgreSQL vs SQLite

- SQLite "works great as the database engine for most low to medium traffic websites… fewer than 100K hits/day should work fine", but "only supports one writer at a time per database file", and for many concurrent writers or data on another machine, choose client/server. https://www.sqlite.org/whentouse.html
- Litestream (v0.5.x) streams SQLite replication for "a single server" with backups. https://litestream.io/
- Turso's Multi-DB Schemas (shared schema across many per-tenant databases) "is now deprecated for all new users". https://docs.turso.tech/features/multi-db-schemas So database-per-tenant on SQLite means building your own migration fan-out.
- PostgreSQL 18 and 19 are supported; 19.0 released 2026-11-19, supported to 2031. https://www.postgresql.org/support/versioning/

**(a) One school self-hosting:** SQLite would work for load (a school is far below 100K hits/day). But the platform also needs a job queue, real-time fan-out and RLS; PostgreSQL gives all three in one service (sections 4 below). One Postgres container in Docker Compose is small. Recommendation: PostgreSQL.

**(b) Hundreds of schools:** PostgreSQL, shared schema with `school_id` + RLS.

### Tenancy models (analysis plus sourced RLS facts)

- **Row-level security:** when enabled and no policy exists, "a default-deny policy is used"; superusers, `BYPASSRLS` roles and normally the table owner bypass RLS unless `FORCE ROW LEVEL SECURITY` is set. https://www.postgresql.org/docs/current/ddl-rowsecurity.html So: the app connects as a non-owner role, tables use `FORCE`, and each request sets the tenant in a transaction (`set_config('app.school_id', …, true)`), which policies read.
- **Shared schema + RLS (recommended):** one migration run, one connection pool, cheap per tenant; a single-school install is just a host with one tenant, so there is one code path. Risk: a missing policy leaks data; mitigate with default-deny plus a CI test that every table with `school_id` has RLS forced.
- **Schema per tenant:** migrations must run N times; hundreds of schemas strain catalog and pooling (analysis, not sourced).
- **Database per tenant:** strongest isolation, easiest per-school export/delete; migration fan-out and N pools. Worth offering later only for a school that contractually needs it.

### Query layer for TypeScript

- **Drizzle (recommended):** schema as TypeScript, `drizzle-kit` migrations; RLS policies declared in the schema with `pgPolicy`/`withRLS`, and drizzle-kit enables or disables RLS to match. https://orm.drizzle.team/docs/rls Stable 0.45.4; 1.0.0-rc.6 (2026-11-20) on `rc`. 53.4M weekly downloads. Apache-2.0. https://registry.npmjs.org/drizzle-orm Has an Effect-native driver on `@effect/sql-pg` (1.0 rc). Drizzle docs `pg/connect-effect-postgres.mdx`.
- **Kysely (runner-up):** a typed SQL query builder with plain `up`/`down` migration files. https://kysely.dev/docs/migrations 0.29.9, MIT, 34.1M weekly. https://registry.npmjs.org/kysely No schema-as-code, so types come from a generator or hand-written interfaces.
- **Prisma:** `latest` on npm is `8.0.0-rc.42` on 2026-12-08, i.e. a release candidate sits on the `latest` tag. https://registry.npmjs.org/prisma Its own schema language is a second language for agents (analysis). Not recommended.
- **`effect/sql`:** fine inside an Effect codebase, but `@stability unstable` (section 2).

## 4. Real-time and background jobs

- **Jobs without new infrastructure:**
  - pg-boss 12.41.0 (MIT): "a job queue built in Node.js on top of PostgreSQL", using `SKIP LOCKED` so "concurrent workers claim jobs without blocking each other". https://github.com/timgit/pg-boss , https://registry.npmjs.org/pg-boss
  - Graphile Worker 0.18.1 (MIT): retries with exponential backoff, "up to 10,000 jobs per second", jobs start "in milliseconds thanks to Postgres' LISTEN/NOTIFY", cron with backfill, debounce and cancel. https://worker.graphile.org/ , https://registry.npmjs.org/graphile-worker
  - Effect `workflow`: durable workflows, but `unstable` (section 2).
  - Pick one; both are fine. pg-boss has more downloads (6.0M vs 1.5M weekly, https://api.npmjs.org/downloads/point/last-week/); Graphile Worker has cron backfill built in.
- **Real-time:**
  - Notifications, gradebook updates, "new message" badges: **Server-Sent Events** (one-way; Hono `streamSSE`). https://hono.dev/docs/helpers/streaming
  - Chat typing indicators and live presence: **WebSockets** (Hono WebSocket helper on Node). https://hono.dev/docs/helpers/websocket
  - Fan-out across app processes: PostgreSQL `LISTEN/NOTIFY`; payload "must be shorter than 8000 bytes", so send an ID and read the row. https://www.postgresql.org/docs/current/sql-notify.html
  - Redis only if a host outgrows this (analysis).
- Note: the school already runs Zulip for staff chat ([platform options](2026-11-30-platform-technology-options.md)); whether platform messaging replaces or links to Zulip is a product decision, not answered here.

## 5. Modular monolith vs microservices

- Fowler: "Almost all the successful microservice stories have started with a monolith that got too big and was broken up", and systems built as microservices from scratch often "ended up in serious trouble"; microservices carry a "MicroservicePremium". https://martinfowler.com/bliki/MonolithFirst.html
- Shopify runs a Rails **modular monolith** and splits out services only "for good reasons", because "splitting a single monolithic application into a distributed system of services increases the overall complexity considerably". https://shopify.engineering/shopify-monolith
- **For this project (analysis):** one deployable is what makes self-hosting easy (one container plus Postgres) and what lets an agent run the whole test suite locally. Modularity comes from code boundaries, not network boundaries:
  - each feature (gradebook, attendance, billing, admissions…) is a package under `modules/<name>` with one public `index.ts`; other modules may import only that;
  - enforce with `dependency-cruiser` rules in CI (18.9.0, MIT, https://registry.npmjs.org/dependency-cruiser), the TS counterpart of Shopify's boundary tooling;
  - each module registers its routes, tables, jobs, permissions and UI entry points through a manifest; a school's enabled-modules list decides what is mounted, and the front end lazy-loads only the routes a role may see, which meets the "a module a role doesn't need never loads" goal.

## Recommendation (analysis)

**Recommended stack**

1. **TypeScript everywhere**, Node.js LTS, pnpm, TypeScript 7 strict checks.
2. **Hono** HTTP server with **oRPC** procedures (typed client for the web app, OpenAPI for integrations, MCP tools for free) and **Zod** validation.
3. **PostgreSQL** (one shared database; `school_id` + forced RLS), **Drizzle** schema and migrations.
4. **pg-boss** (or Graphile Worker) for jobs and cron; **SSE** for notifications, **WebSockets** for chat, **LISTEN/NOTIFY** for fan-out. No Redis.
5. **Better Auth** (organizations = schools; OIDC/SAML SSO per school, e.g. Google Workspace), as a **modular monolith** shipped as one container + Postgres, with `dependency-cruiser` boundary rules.

Why: it is the most-written language on GitHub, its types catch most agent errors before tests run, it needs one language and one database for every feature (auth, jobs, real-time, tenancy), every piece is stable and replaceable, and self-hosting is one Compose file with two containers.

**Runner-up:** the same stack with **Effect 4** for the backend core (`effect/Schema`, Layers, typed errors, Drizzle's Effect driver, later `effect/workflow`). Choose it once `effect/sql`, `http-api` and `workflow` are `stable`, or now if the owner accepts possible breaking changes in minor releases and vendors Effect's source for agents as the Effect team advises. A distant third is **Elixir/Phoenix** (best real-time story, Oban jobs), held back by inference-only typing today and a second language for any rich client.

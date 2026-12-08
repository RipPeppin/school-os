# TypeScript full-stack frameworks and self-hostable backend platforms for school-os

Checked 2026-12-08. Question: is there one batteries-included TypeScript framework, or one self-hostable backend platform, that covers the school-os server side better than assembling Hono + oRPC + Zod + Drizzle + Better Auth + pg-boss (+ Zero for sync)?

Builds on [2026-12-08-school-platform-backend-stack.md](2026-12-08-school-platform-backend-stack.md) (language choice, Effect 4 stability, Drizzle, pg-boss, Better Auth SSO plugin). Facts there are linked, not repeated.

## Not verified

- **SAML in each option.** I confirmed SAML only for self-hosted Supabase (doc page) and Better Auth (previous note). For AdonisJS (Ally provider list), NestJS (`@nestjs/authentication` feature list) and Wasp (provider list) SAML is simply **not listed**; I did not search their issue trackers or third-party packages. Appwrite and Convex SAML: not checked.
- **Encore.ts cron jobs when self-hosted.** The docs say cron jobs do not run locally or in preview environments; I did not find a statement on whether they run in a self-built Docker image without Encore Cloud. Treat as a likely gap.
- **TanStack Start, React Router and Fresh agent docs** (llms.txt, MCP). Not checked.
- **Lucid (AdonisJS) type strength vs Drizzle.** Not compared by reading Lucid's type definitions; the claim below is analysis.
- **Why PocketBase's GitHub repo is archived.** Its README says the repo moved to `ganigeorgiev.com/pocketbase/pocketbase`; I did not open that site or find a stated reason.
- **Triplit's status.** Only activity data was read (last commit 2025-09-11, last npm client release 2025-07-31). No first-party statement about maintenance was found.
- **Electric's move to `neondatabase/electric`** (GitHub redirect, description "The agent platform built on sync"). I did not read an announcement; ownership change is inferred from the redirect only.
- **InstantDB and Convex self-host RAM footprint.** Not measured or documented on the pages read.
- **Bun's licence.** GitHub reports `NOASSERTION` (no single SPDX id); I did not read Bun's licence file.
- **Hasura version used by Nhost** (v2 vs DDN/v3) not checked.

## Answer

- **No single framework or platform beats the assembled stack for school-os.** Every option fails at least one hard requirement: SAML/OIDC per school, PostgreSQL with row-level multi-tenancy, jobs without Redis, a single Docker image, fit with React + TanStack Router, or fit with a Postgres sync engine (Zero/Electric).
- **Closest frameworks:** NestJS 12 (now ships first-party auth with OIDC, Drizzle, mail, storage, queues, agent skills and llms.txt) and AdonisJS 7 (cohesive, llms.txt, typed client + TanStack Query, queues with a database backend). Both lack listed SAML; NestJS jobs need Redis; AdonisJS uses its own ORM (Lucid) and its queue package is experimental.
- **Closest platform:** self-hosted Supabase (Postgres, auth with SAML, storage, realtime, Postgres queues, MCP), but it is ~a dozen containers with a 4 GB RAM minimum, and business logic still needs its own server.
- **Convex** is the most agent-friendly platform and has its own reactivity, but it is not SQL, its licence is FSL (source-available, Apache-2.0 after a delay), and it has no SAML in its docs index.
- Ranking is in "Verdict (analysis)" at the end.

## Sources

- GitHub repo metadata (stars, licence, last push, archived flag, latest release) via `gh api repos/<owner>/<repo>` on 2026-12-08, for every repo named in the table below.
- npm registry metadata (latest version, date, licence): https://registry.npmjs.org/ (`@adonisjs/core`, `@nestjs/core`, `rwsdk`, `@redwoodjs/core`, `encore.dev`, `effect`, `@effect/platform`, `create-t3-app`, `create-better-t-stack`, `react-router`, `@tanstack/react-start`, `next`, `@supabase/supabase-js`, `convex`, `pocketbase`, `appwrite`, `@nhost/nhost-js`, `@instantdb/react`, `@triplit/client`, `jazz-tools`, `@rocicorp/zero`, `@electric-sql/client`, `better-auth`, `hono`)
- AdonisJS docs index: https://docs.adonisjs.com/llms.txt ; Queues: https://docs.adonisjs.com/guides/digging-deeper/queues.md ; Social auth: https://docs.adonisjs.com/guides/auth/social-authentication.md
- NestJS docs index: https://docs.nestjs.com/llms.txt ; Batteries included: https://docs.nestjs.com/faq/batteries-included.md ; Authentication: https://docs.nestjs.com/security/authentication
- Wasp docs index: https://wasp.sh/llms.txt ; Wasp 1.0 is coming: https://wasp.sh/blog/2026/10/20/wasp-1-0-is-coming.md ; Jobs: https://wasp.sh/docs/advanced/jobs ; Auth: https://wasp.sh/docs/auth/overview ; Pages and routes: https://wasp.sh/docs/advanced/links
- Encore docs index: https://encore.dev/llms.txt ; Encore.ts: https://encore.dev/docs/ts.md ; Self-host build: https://encore.dev/docs/ts/self-host/build.md ; Infra config: https://encore.dev/docs/self-host/configure-infra.md ; Cron: https://encore.dev/docs/ts/primitives/cron-jobs.md
- RedwoodGraphQL README: https://github.com/redwoodjs/graphql ; RedwoodSDK README: https://github.com/redwoodjs/sdk
- create-t3-app README: https://github.com/t3-oss/create-t3-app ; Better-T-Stack README: https://github.com/AmanVarshney01/create-better-t-stack
- TanStack Start overview: https://tanstack.com/start/latest/docs/framework/react/overview
- React Router modes: https://reactrouter.com/start/modes
- Next.js deploying: https://nextjs.org/docs/app/getting-started/deploying ; self-hosting: https://nextjs.org/docs/app/guides/self-hosting
- Bun SQL: https://bun.com/docs/runtime/sql ; Bun S3: https://bun.com/docs/runtime/s3
- Fresh introduction: https://fresh.deno.dev/docs/introduction
- Supabase self-hosting with Docker: https://supabase.com/docs/guides/self-hosting/docker ; self-hosted SAML: https://supabase.com/docs/guides/self-hosting/self-hosted-saml-sso ; Queues: https://supabase.com/docs/guides/queues ; MCP: https://supabase.com/docs/guides/getting-started/mcp
- Convex self-hosted README: https://github.com/get-convex/convex-backend/blob/main/self-hosted/README.md ; licence: https://github.com/get-convex/convex-backend/blob/main/LICENSE.md ; docs index: https://docs.convex.dev/llms.txt
- PocketBase README: https://github.com/pocketbase/pocketbase ; JS hooks: https://pocketbase.io/docs/js-overview/
- Appwrite self-hosting: https://appwrite.io/docs/advanced/self-hosting ; installation: https://appwrite.io/docs/advanced/self-hosting/installation
- Nhost README: https://github.com/nhost/nhost
- InstantDB README: https://github.com/instantdb/instant ; self-hosting: https://www.instantdb.com/docs/self-hosting
- Triplit README: https://github.com/aspen-cloud/triplit
- Jazz README: https://github.com/garden-co/jazz

## 1. Snapshot (2026-12-08)

| Option | Latest (npm / release) | Licence | GitHub stars, last push | Notes |
|---|---|---|---|---|
| AdonisJS | `@adonisjs/core` 7.7.2 (2026-11-30) | MIT | 19.2k, 2026-12-05 | Active |
| NestJS | `@nestjs/core` 12.6.3 (2026-11-26) | MIT | 77.3k, 2026-12-08 | Active |
| RedwoodSDK | `rwsdk` 1.7.5 (2026-10-22) | MIT | 1.7k, 2026-12-03 | Cloudflare only |
| RedwoodGraphQL (old RedwoodJS) | `@redwoodjs/core` 8.9.0 (2025-10-21) | MIT | 17.6k, 2026-11-07 | No npm release for 13 months |
| Wasp | v0.26.1 (2026-10-23) | MIT | 18.8k, 2026-12-08 | Beta; 1.0 "ETA ~6 months" |
| Encore.ts | `encore.dev` 1.58.12 (2026-12-08) | MPL-2.0 | 12.8k, 2026-12-08 | Active |
| Effect | `effect` 4.2.1 (2026-12-06) | MIT | 17.9k, 2026-12-08 | `@effect/platform` stuck at 0.97.2 (v3 era); v4 lives in `effect` itself (see previous note) |
| create-t3-app | 7.40.0 (2025-11-05) | MIT | 29.3k, 2025-12-13 | Quiet for a year |
| Better-T-Stack | `create-better-t-stack` 3.49.3 (2026-11-30) | MIT | 5.9k, 2026-12-08 | Active scaffolder |
| React Router | `react-router` 8.5.3 (2026-11-24) | MIT | 56.7k, 2026-12-08 | v8 |
| TanStack Start | `@tanstack/react-start` 1.170.1 (2026-12-05) | MIT | 15.5k (router repo) | "TanStack Start is stable" |
| Next.js | `next` 16.5.1 (2026-12-07) | MIT | 144k | |
| Bun | bun-v1.4.5 (2026-11-19) | NOASSERTION | 97.4k | |
| Fresh (Deno) | 2.3.3 (2026-04-28) | MIT | 13.8k, 2026-10-17 | Slower cadence |
| Supabase | `@supabase/supabase-js` 2.120.0 | Apache-2.0 (platform) | 116k, 2026-12-08 | |
| Convex | `convex` 1.51.1 (2026-12-02) | Backend FSL-1.1-Apache-2.0; client Apache-2.0 | 12.8k, 2026-12-08 | |
| PocketBase | v0.40.6 (2026-10-23) | MIT | 61.6k, **archived on GitHub** | Repo moved off GitHub; pre-1.0 |
| Appwrite | `appwrite` 30.0.0 (2026-12-07) | BSD-3-Clause | 59k, 2026-12-08 | |
| Nhost | `@nhost/nhost-js` 4.10.0 | MIT | 9.4k, 2026-12-08 | Built on Hasura (Apache-2.0, 32.1k) |
| InstantDB | `@instantdb/react` 1.0.67 (2026-08-31) | Apache-2.0 | 10.6k, 2026-11-05 | |
| Triplit | `@triplit/client` 1.0.50 (2025-07-31) | AGPL-3.0 | 3.1k, 2026-01-19 | Last commit 2025-09-11: stalled |
| Jazz | `jazz-tools` 2.0.0-beta.8 (2026-12-07) | MIT | 275 (new repo, created 2026-01-04) | "Jazz 2.0 (beta), with an entirely new API" |
| Zero | `@rocicorp/zero` 1.12.0 (2026-11-12) | Apache-2.0 | 3.5k (`rocicorp/mono`) | Current lean |
| Electric | `@electric-sql/client` 1.5.28 (2026-09-09) | Apache-2.0 | 10.4k, repo now `neondatabase/electric` | See Not verified |

## 2. Batteries-included frameworks

### AdonisJS 7

- **Covers:** "routing, validation, the Lucid ORM, authentication, testing, and more" as first-party packages; docs index also lists Drive (local, S3, GCS, R2 file storage), Mail, Cache, Atomic locks, Server-Sent Events via Transmit, Inertia (React/Vue), a type-safe API client (Tuyau) with a TanStack Query integration, and an OAuth server (Sesame) that can protect an MCP endpoint. https://docs.adonisjs.com/llms.txt
- **Jobs:** `@adonisjs/queue` "is currently experimental. Its API may change between minor releases". Backends: Redis (recommended), **Database** (PostgreSQL, MySQL, SQLite through Lucid), Sync. https://docs.adonisjs.com/guides/digging-deeper/queues.md
- **Auth:** social login via `@adonisjs/ally` with providers `discord, facebook, github, google, linkedin, linkedinOpenidConnect, spotify, twitter, twitterX`, plus custom drivers. No SAML or generic OIDC provider listed. https://docs.adonisjs.com/guides/auth/social-authentication.md
- **Multi-tenancy:** no page in the docs index (searched "tenan").
- **Agent-friendliness:** llms.txt, llms-full.txt, every page as `.md`. https://docs.adonisjs.com/llms.txt
- **Fit (analysis):** React works via Inertia (Adonis owns routing) or API-only + Tuyau. With TanStack Router you would use API-only mode and lose part of the value. Zero needs a Drizzle-like schema to generate its own; Lucid has no Zero bridge, so the Zero schema would be hand-maintained.

### NestJS 12

- **Covers (first-party, per its own page):** validation with class-validator "or Zod, Valibot, ArkType and other Standard Schema libraries"; `@nestjs/authentication` (passwords, sessions, tokens, 2FA, magic links, **OpenID Connect providers such as Google**, API keys); `@nestjs/authorization`; `@nestjs/bullmq` jobs; `@nestjs/schedule`; mail (`@nestjs/mail`); file storage incl. S3/R2 (`@nestjs/storage`); WebSockets and SSE; GraphQL; microservices; observability. "Background jobs run on Redis, through BullMQ." https://docs.nestjs.com/faq/batteries-included.md , https://docs.nestjs.com/llms.txt
- **ORM:** first-party `@nestjs/drizzle`, plus Prisma, TypeORM, MongoDB recipes. https://docs.nestjs.com/llms.txt
- **Multi-tenancy:** a tutorial "Build a multi-tenant SaaS backend, with organizations, roles, invitations and tenant-scoped queries". https://docs.nestjs.com/llms.txt
- **Auth detail:** OIDC routes such as `GET /auth/oidc/google/login` and an `OidcAccountResolver`. SAML not listed. https://docs.nestjs.com/security/authentication
- **Agent-friendliness:** llms.txt; the CLI scaffolds "an `AGENTS.md` and the agent skills for coding agents"; official agent skills repo; MCP-server tutorial. https://docs.nestjs.com/llms.txt
- **Fit (analysis):** API-only server, so React + TanStack Router on the client is natural. Its module system maps well onto school-os's per-school modules. Downsides for agent work: dependency injection with decorators fails at **runtime** (missing provider) rather than compile time, and BullMQ adds Redis, which breaks the "no Redis, one image" plan unless pg-boss is wired in by hand. Typed client generation needs OpenAPI or oRPC on top.

### Wasp

- React + Node.js + Prisma, "auth, database, routing, deployment" handled by a compiler; spec now written in TypeScript (`main.wasp.ts`). https://wasp.sh/llms.txt
- **Status:** still Beta; "Wasp 1.0 is now officially in the works! ETA: ~6 months" (2026-10-20). https://wasp.sh/blog/2026/10/20/wasp-1-0-is-coming.md
- **Jobs:** `executor: "PgBoss"` with cron schedules, so jobs run on PostgreSQL. https://wasp.sh/docs/advanced/jobs
- **Auth:** username/password, email, Discord, GitHub, Google, Keycloak, Slack. Keycloak is the only route to OIDC/SAML (via a Keycloak bridge). https://wasp.sh/docs/auth/overview
- **Routing:** "Wasp collects every route … and turns them into a single React Router configuration." https://wasp.sh/docs/advanced/links So **not TanStack Router**.
- Wasp 0.26 added "parallel worktrees" and `wasp show` (agent-oriented features). https://wasp.sh/llms.txt
- **Fit (analysis):** closest to "one thing covers it", and it already uses pg-boss. But Prisma instead of Drizzle, React Router instead of TanStack Router, no sync-engine story, compiler-generated code agents can't edit directly, and pre-1.0.

### Encore.ts

- "Declare infrastructure like databases, Pub/Sub, cron jobs, and object storage in your application code"; typed APIs with request validation and client generation; MCP server (`encore mcp run`) and agent skills. https://encore.dev/llms.txt , https://encore.dev/docs/ts.md
- **Self-host:** `encore build docker` produces an image; an infrastructure config is "required if your app uses databases, caches, Pub/Sub, object storage, or secrets". https://encore.dev/docs/ts/self-host/build.md Pub/Sub providers in self-host config: `gcp_pubsub`, `aws_sns_sqs`, `nsq`; caches need Redis; storage `s3`/`gcs`. https://encore.dev/docs/self-host/configure-infra.md
- **Cron:** "Cron Jobs do not run when developing locally or in Preview Environments." https://encore.dev/docs/ts/primitives/cron-jobs.md (self-host behaviour: see Not verified).
- **Licence / lock-in (analysis):** MPL-2.0; the best experience is tied to Encore Cloud, and Pub/Sub needs NSQ or a cloud service, so a single-image self-host means extra infrastructure. No first-party auth (bring your own).

### RedwoodSDK and RedwoodGraphQL

- RedwoodSDK is "a modern React framework for building full-stack web apps on Cloudflare"; README lists "(For Cloudflare (workerd) only)". https://github.com/redwoodjs/sdk , https://github.com/redwoodjs/graphql
- RedwoodGraphQL (old RedwoodJS) last npm release 2025-10-21. **Out:** Cloudflare-only breaks self-hosting with one Docker image.

### Effect 4 full stack

- Status unchanged from the [previous note](2026-12-08-school-platform-backend-stack.md) (written today): `effect` 4.2.1 bundles HTTP, RPC, SQL, workflow and cluster, still tagged `@stability unstable`. No auth, mail or storage packages; you would still add Better Auth. `@effect/platform` on npm is stuck at 0.97.2 (2026-09-09), the v3-era package. https://registry.npmjs.org/@effect/platform

### Stack templates: Better-T-Stack and create-t3-app

- **Better-T-Stack** scaffolds exactly the current lean: frontend "React (TanStack Router, React Router, TanStack Start)…", backend "Hono, Express, Fastify, Elysia, Self, Convex", API "tRPC or oRPC", ORM "Drizzle, Prisma", auth "Better Auth or Clerk", and ships a Claude Code plugin with an MCP server. https://github.com/AmanVarshney01/create-better-t-stack
- **create-t3-app** is Next.js + tRPC + Tailwind + Prisma/Drizzle; last release 2025-11-05, last commit 2025-12-13. https://github.com/t3-oss/create-t3-app
- **Fit (analysis):** templates are a starting point, not a framework. Better-T-Stack is worth using once to generate the initial school-os skeleton (Hono + oRPC + Drizzle + Better Auth + TanStack Router), then owned as code.

### React Router 8 framework mode, TanStack Start, Next.js

- **React Router** has Declarative, Data and Framework modes; Framework mode adds route modules with loaders/actions, SSR and type generation. https://reactrouter.com/start/modes It replaces TanStack Router rather than complementing it.
- **TanStack Start:** "TanStack Start is stable"; "relies 100% on TanStack Router"; server functions are "Type-safe RPCs between client and server"; builds with Vite or Rsbuild; React Server Components experimental. https://tanstack.com/start/latest/docs/framework/react/overview
- **Next.js self-hosting:** Node.js server and Docker container support "All" features; static export "Limited"; adapters "Varies". https://nextjs.org/docs/app/getting-started/deploying The ISR/data cache lives "on the local filesystem (on disk) of each Next.js server instance"; multiple instances need extra cache configuration. https://nextjs.org/docs/app/guides/self-hosting
- **Fit (analysis):** none of these covers auth, jobs, mail, ORM or multi-tenancy; they are web layers. TanStack Start is the only one that keeps TanStack Router, and its server functions could replace oRPC for the web client, but oRPC also gives OpenAPI and MCP for external clients, which school-os wants. If school-os needs SSR anywhere (public admissions pages), TanStack Start can host the same Hono/oRPC handlers; for a logged-in app shell on Chromebooks, a static SPA plus API is simpler.

### Bun built-ins and Deno 2 + Fresh

- **Bun** has native SQL bindings for "PostgreSQL, MySQL, MariaDB, and SQLite" with tagged templates and pooling, and a built-in S3 client. https://bun.com/docs/runtime/sql , https://bun.com/docs/runtime/s3 These remove a driver and an S3 SDK but not auth, jobs, validation or migrations.
- **Fresh 2:** "a small, fast and extensible full stack web framework built on Web Standards"; "if you want to build a Single-Page-App (=SPA), then Fresh is not the right framework." Preact islands. https://fresh.deno.dev/docs/introduction **Out:** not React + TanStack Router.

## 3. Self-hostable backend platforms

### Supabase (self-hosted)

- Self-host via Docker: storage server, realtime server, configurable S3 storage; "Minimum requirements for running all Supabase components": **4 GB RAM** (8 GB+ recommended). https://supabase.com/docs/guides/self-hosting/docker
- **Auth:** "Set up SAML 2.0 Single Sign-On for self-hosted Supabase with Docker", plus social OAuth sign-in. https://supabase.com/docs/guides/self-hosting/self-hosted-saml-sso
- **Jobs:** Supabase Queues on the PGMQ extension ("Durable Message Queues with Guaranteed Delivery in Postgres") and Cron. https://supabase.com/docs/guides/queues
- **Agents:** official MCP server; the self-hosting docs have an "Enable MCP server" page. https://supabase.com/docs/guides/getting-started/mcp
- **Fit (analysis):** it is PostgreSQL, so Drizzle, RLS and Zero/Electric can sit on top, and it covers auth (incl. SAML), storage, realtime and queues. But it is many containers (not one image), 4 GB minimum hurts a small school box, server-side business logic needs Edge Functions (Deno) or a separate server anyway, and per-school multi-tenancy is DIY RLS (same as the assembled stack). Lock-in is low because the data is plain Postgres.

### Convex (self-hosted open source)

- Self-hosted backend + dashboard via `docker compose up`; "By default the Convex backend will store all state in a local SQLite database", Postgres or MySQL optional; "Self-hosted Convex supports all the free-tier features of the cloud-hosted product. The cloud-hosted product is optimized for scale." https://github.com/get-convex/convex-backend/blob/main/self-hosted/README.md
- **Licence:** "Functional Source License, Version 1.1, Apache 2.0 Future License" (FSL-1.1-Apache-2.0). https://github.com/get-convex/convex-backend/blob/main/LICENSE.md That is source-available, not OSI open source, until each release converts.
- **Covers:** reactive queries (its own sync), scheduled functions, cron, file storage, Convex Auth (email/password, magic link), custom OIDC and JWT providers, WorkOS AuthKit, TanStack Start quickstart, MCP server and Claude Code/Codex/Cursor plugins, a "Porting from SQL" recipe. https://docs.convex.dev/llms.txt
- **Fit (analysis):** the best agent story of any platform (typed end to end, one function model, MCP, plugins). But it replaces PostgreSQL, Drizzle, RLS and Zero with Convex's document model, which is high lock-in for student records that must survive decades and feed SQL reporting. No SAML in the docs index (OIDC only; WorkOS is a paid SaaS). FSL conflicts with a "free, open-source" school-os if Convex is bundled.

### PocketBase

- Go backend in one file: embedded SQLite with realtime subscriptions, files and users, admin UI, REST API; "full backward compatibility is not guaranteed before reaching v1.0.0". GitHub repo archived; README says it "has moved to https://ganigeorgiev.com/pocketbase/pocketbase". https://github.com/pocketbase/pocketbase
- JS hooks run on "embedded ES5 JavaScript engine (goja)"; "you can't use directly TypeScript (without transpiling it to JS on your own)". https://pocketbase.io/docs/js-overview/
- **Out (analysis):** SQLite only, ES5 hooks without npm, pre-1.0, one maintainer, off GitHub. Great for tiny apps, wrong for a multi-tenant SIS.

### Appwrite

- Self-host on Docker or Kubernetes (Helm "with built-in or managed PostgreSQL, Redis, ClickHouse, and S3"). https://appwrite.io/docs/advanced/self-hosting Minimum "2 CPU cores, 4GB of RAM, 2GB of swap memory"; the reference compose file defines 21 containers (Traefik, Appwrite services, Postgres, Redis, ClickHouse, function executors). https://appwrite.io/docs/advanced/self-hosting/installation
- **Fit (analysis):** heavy, its own data API rather than SQL you own, server logic in Appwrite Functions. Not a fit for an agent-written TypeScript codebase that wants compile-time types over its own schema.

### Nhost / Hasura

- "Open source Firebase alternative with GraphQL": PostgreSQL, Hasura GraphQL, Auth, Storage, Node.js serverless functions; CLI with an MCP server; self-hosting option. https://github.com/nhost/nhost
- **Fit (analysis):** Postgres is good, but the API is Hasura GraphQL with permission metadata, a second language for agents next to TypeScript, and it adds Hasura (Haskell) and several services to self-host.

### InstantDB

- "Instant is fully open source!" with VPS/AWS self-hosting guides; auth with magic-code email (Postmark); sync server in Clojure over Postgres, data stored as triples. https://www.instantdb.com/docs/self-hosting , https://github.com/instantdb/instant
- **Fit (analysis):** triples in one Postgres means school data is not normal relational tables you can query or migrate with Drizzle. Clojure server is outside the TypeScript toolchain agents check.

### Triplit and Jazz

- **Triplit:** AGPL-3.0, last commit 2025-09-11 (see Not verified). **Out:** stalled.
- **Jazz 2.0:** "a relational database with tables, blobs, durable streams, collaborative rich text … protected by declarative permissions. It runs in your existing cloud as part of your backend"; "This is Jazz 2.0 (beta), with an entirely new API"; "LLMs: please follow the docs rather than what you learned about Jazz in training." https://github.com/garden-co/jazz **Out for now (analysis):** beta, new API that models have not seen, small community.

## 4. Coverage matrix (analysis, from the facts above)

Legend: Y = first-party, P = partial / experimental / via plugin, N = not provided, ? = not checked.

| | Routing+validation | Google/OIDC | SAML | ORM+migrations | Jobs w/o Redis | Mail | Realtime | Multi-tenancy | Files | One Docker image | TanStack Router | Postgres sync engine (Zero/Electric) |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| **Assembled lean** (Hono, oRPC, Zod, Drizzle, Better Auth, pg-boss) | Y | Y | Y (Better Auth SSO) | Y | Y | add nodemailer | SSE/WS | RLS + Better Auth orgs | add S3 SDK | Y | Y | Y |
| AdonisJS 7 | Y | P (Google; OIDC custom driver) | N listed | Y (Lucid) | P (experimental DB queue) | Y | SSE | N | Y | Y | API-only | P (no Lucid bridge) |
| NestJS 12 | Y (Standard Schema) | Y | N listed | Y (`@nestjs/drizzle`) | N (BullMQ/Redis) | Y | Y | tutorial | Y | N (+Redis) | API-only | Y (with Drizzle) |
| Wasp | Y | Y (Google, Keycloak) | via Keycloak | Y (Prisma) | Y (pg-boss) | Y | WS | N | ? | Y | N (React Router) | N |
| Encore.ts | Y | N (BYO) | N | BYO (Drizzle guide) | P (Pub/Sub needs NSQ/cloud) | N | ? | N | Y | N (+infra) | API-only | Y (with Drizzle) |
| TanStack Start | P (server fns) | N | N | N | N | N | N | N | N | Y | Y | Y |
| Supabase | Y (PostgREST) | Y | Y | plain Postgres (Drizzle works) | Y (PGMQ) | auth mail | Y | DIY RLS | Y | N (many containers, 4 GB) | Y (client) | Y |
| Convex | Y | Y (OIDC) | N listed | own schema, not SQL | Y | N | Y (own) | DIY | Y | Y (backend + dashboard) | Y | replaces it |
| PocketBase | Y | ? | ? | own, SQLite | ? | ? | Y | N | Y | Y | Y (client) | N |
| Appwrite | Y | ? | ? | own | ? | ? | ? | ? | Y | N (21 containers) | Y (client) | N |

## Verdict (analysis)

**No.** Nothing on this list beats the assembled Hono + oRPC + Zod + Drizzle + Better Auth + pg-boss stack for school-os. The decisive requirements are SAML/OIDC per school, PostgreSQL with RLS-based tenancy, jobs on Postgres (no Redis), one Docker image, TanStack Router on the client and a Postgres sync engine. Only the assembled stack meets all of them; each "batteries" option trades one away. The real cost of assembling, glue code and choosing versions, is smaller for agents than for humans, and Better-T-Stack can generate the initial skeleton.

Top 3 alternatives, if the project wanted fewer moving parts:

1. **NestJS 12.** The strongest single framework today: first-party OIDC auth, Drizzle, Standard Schema (Zod) validation, mail, storage, SSE/WebSockets, a multi-tenant tutorial, agent skills, AGENTS.md scaffolding and llms.txt. Its modules suit school-os's per-school modules. Against it: SAML is not listed, jobs need Redis via BullMQ, and decorator-based dependency injection moves wiring errors from compile time to runtime, which works against agent feedback loops. Usable as a "shell" around Drizzle + Better Auth + pg-boss, but that is assembly again with more ceremony.
2. **AdonisJS 7.** The most cohesive Rails-like TypeScript framework, with llms.txt, a typed client + TanStack Query, mail, Drive, SSE, and a queue that can run on the database. Against it: no SAML/OIDC providers listed, no multi-tenancy support, the queue is experimental, and its own ORM (Lucid) cuts it off from Drizzle tooling (Drizzle agent skill, drizzle-zero schema generation).
3. **Supabase self-hosted, as a platform layer.** The only option here that covers SAML out of the box, on plain PostgreSQL, with storage, realtime and Postgres queues, so lock-in stays low and Zero/Electric can still attach. Against it: about a dozen containers and a 4 GB RAM minimum instead of one image, and school-os would still need its own TypeScript server for business logic, so it adds services rather than removing libraries.

Noted but not ranked: **Convex** has the best agent tooling and built-in reactivity, but the FSL licence, a non-SQL data model for long-lived student records, and no SAML rule it out for school-os. **Wasp** already uses pg-boss and is the most "one thing" option, but it is Prisma + React Router, pre-1.0 and has no sync story.

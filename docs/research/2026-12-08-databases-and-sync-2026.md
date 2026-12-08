# Databases, data layers and sync engines for school-os (late 2026)

Checked 2026-12-08. Question: what is new in databases, query layers, job queues and sync engines, and does anything beat the current lean for school-os (PostgreSQL + Drizzle + pg-boss + Zero)? How does the answer change for a Go or Rust backend?

Builds on [2026-12-08-school-platform-backend-stack.md](2026-12-08-school-platform-backend-stack.md) (Postgres vs SQLite, RLS tenancy, Drizzle/Kysely/Prisma, pg-boss/Graphile Worker), [2026-12-08-p2p-and-multi-server-hosting.md](2026-12-08-p2p-and-multi-server-hosting.md) (sync-engine table, Litestream, LiteFS) and [2026-12-08-school-platform-hosting-and-licensing.md](2026-12-08-school-platform-hosting-and-licensing.md) (tenancy for managed hosting). Facts there are linked, not repeated.

Versions and dates come from GitHub release/tag APIs (`gh api repos/<owner>/<repo>/releases/latest`) and the npm registry (`https://registry.npmjs.org/<package>`), read on 2026-12-08.

## Not verified

- **Zero query endpoint in a non-TypeScript language.** The docs say the mutate endpoint can be written "in any programming language" (protocol undocumented, see source). The query endpoint must return Zero's query AST; I found no statement either way on writing it outside TypeScript. That it is impractical is my inference.
- **Zero, PowerSync, Electric memory/CPU footprint.** Zero's deployment page lists bottlenecks but no minimum RAM; I did not run any of them.
- **PowerSync Open Edition vs Enterprise feature gap.** Still open (as in the earlier note).
- **Jazz 2.0 server languages and permission model details.** Read the README only.
- **Triplit's status.** Its last push was 2026-01-19 and last release 2025-07-31; I did not find a statement on whether it is maintained.
- **Why Neon's public repo has had no commit since 2026-08-31.** Fact checked; cause not checked.
- **InstantDB self-hosting.** The README says only that the server can be started locally for development; no production self-host guide was read.
- **Inngest and Hatchet infrastructure needs, MikroORM 7, Ent, Bun, SeaORM, Diesel changes.** Versions only; no feature reading.
- **OrioleDB, ParadeDB, Nile performance claims.** Vendor statements, not tested.
- **Drizzle 1.0 final date.** Only the `rc` tag was seen.

## Answer (short)

- **Database: PostgreSQL stays.** 19.0 is out (2026-11-19). The new features that matter here are small but real: logical replication can switch on without a restart, `REPACK CONCURRENTLY`, and 18's `uuidv7()`, virtual generated columns, async I/O and OAuth. pgvector reached 1.0 today. No newcomer beats plain Postgres for one Docker image; Xata (Apache-2.0, Kubernetes) and Nile (public preview) are only worth a look for the many-school host.
- **SQLite per school is now credible but not better.** Turso Database (Rust SQLite rewrite, MIT) is "production ready" with MVCC `BEGIN CONCURRENT`, but its sync is beta and its self-hosted sync server is for development only. Cloudflare D1/Durable Objects cap each database at 10 GB. It would still mean two code paths or giving up Postgres-only tools (RLS, pg-boss, Zero).
- **Sync engine: Zero (1.12.0) is still the best fit for a TypeScript backend** with server-enforced permissions: server-defined queries and mutators, one `rocicorp/zero` container, Postgres as the only source of truth. It effectively requires a TypeScript API for its query endpoint. PowerSync and Electric work with any backend language.
- **Query layer: Drizzle** (0.45.4 stable, 1.0.0-rc.6). Prisma 7 removed the Rust engine but Prisma 8 is in RC on `latest`. Kysely remains the fallback.
- **Queue: pg-boss** is fine. DBOS (MIT, TS/Go/Python, Postgres only) is the one new option worth a spike if durable multi-step workflows matter (report-card generation, imports). River (Go) is the pick for Go and now has a Rust client.

## Sources

PostgreSQL
- PostgreSQL 19 release notes (release date 2026-11-19): https://www.postgresql.org/docs/release/19.0/
- PostgreSQL 18 release notes (2025-09-25): https://www.postgresql.org/docs/release/18.0/
- pgvector changelog (1.0.0, 2026-12-08): https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md
- pg_cron: https://github.com/citusdata/pg_cron ; pg_partman: https://github.com/pgpartman/pg_partman
- Neon: https://github.com/neondatabase/neon ; OrioleDB: https://github.com/orioledb/orioledb ; PGlite: https://github.com/electric-sql/pglite ; Xata: https://github.com/xataio/xata ; Nile: https://github.com/niledatabase/niledatabase ; ParadeDB: https://github.com/paradedb/paradedb
- CockroachDB licence: https://github.com/cockroachdb/cockroach/blob/master/LICENSE ; YugabyteDB licensing: https://github.com/yugabyte/yugabyte-db/blob/master/LICENSE.md

SQLite
- Turso Database README: https://github.com/tursodatabase/turso
- Turso concurrent writes: https://docs.turso.tech/tursodb/concurrent-writes ; feature status: https://docs.turso.tech/feature-status ; sync usage: https://docs.turso.tech/sync/usage ; local sync server: https://docs.turso.tech/sync/local-sync-server
- libSQL: https://github.com/tursodatabase/libsql ; Litestream: https://github.com/benbjohnson/litestream ; LiteFS: https://github.com/superfly/litefs
- Cloudflare D1 limits: https://developers.cloudflare.com/d1/platform/limits/ ; Durable Objects limits: https://developers.cloudflare.com/durable-objects/platform/limits/

Sync engines
- Zero: queries https://zero.rocicorp.dev/docs/queries ; mutators (Context7 `/rocicorp/zero-docs`, `contents/docs/mutators.mdx`, https://github.com/rocicorp/zero-docs/blob/main/contents/docs/mutators.mdx) ; deployment https://zero.rocicorp.dev/docs/deployment ; zero-cache config https://zero.rocicorp.dev/docs/zero-cache-config
- Electric: writes https://electric-sql.com/docs/guides/writes ; auth https://electric-sql.com/docs/guides/auth
- PowerSync: https://github.com/powersync-ja/powersync-service ; writes https://docs.powersync.com/installation/app-backend-setup/writing-client-changes
- Convex licence: https://github.com/get-convex/convex-backend/blob/main/LICENSE.md ; InstantDB: https://github.com/instantdb/instant ; Triplit: https://github.com/aspen-cloud/triplit ; LiveStore: https://github.com/livestorejs/livestore ; Jazz: https://github.com/garden-co/jazz ; Replicache: https://replicache.dev/

Query layers and queues
- Prisma 7.0.0 release: https://github.com/prisma/prisma/releases/tag/7.0.0
- npm registry for drizzle-orm, drizzle-kit, prisma, kysely, @mikro-orm/core, pg-boss, graphile-worker, @dbos-inc/dbos-sdk; crates.io for sqlx: https://crates.io/api/v1/crates/sqlx
- River: https://github.com/riverqueue/river ; Hatchet self-hosting: https://docs.hatchet.run/self-hosting ; Inngest licence: https://github.com/inngest/inngest/blob/main/LICENSE.md ; Trigger.dev Docker self-hosting: https://trigger.dev/docs/self-hosting/docker ; DBOS: https://github.com/dbos-inc/dbos-transact-ts , https://github.com/dbos-inc/dbos-transact-golang , https://github.com/dbos-inc/dbos-transact-py

## 1. PostgreSQL

### Current versions

- **19.0 released 2026-11-19.** Highlights: `REPACK` (replaces `VACUUM FULL` and `CLUSTER`; `REPACK (CONCURRENTLY)` "without blocking reads and writes"), plan-advice extensions, automatic scaling of I/O workers, "Logical replication can now be enabled without a server restart when wal_level is set to `replica`", logical replication of sequence values, `WAIT` for read-your-writes on standbys, parallel autovacuum of indexes. More OAuth work (validators can add `pg_hba.conf` options, libpq `oauth_ca_file`). https://www.postgresql.org/docs/release/19.0/
- **18.0 released 2025-09-25** (current minor 18.7). Highlights: asynchronous I/O subsystem, `pg_upgrade` keeps optimizer statistics, skip scan, `uuidv7()`, virtual generated columns (now the default kind), OAuth authentication, `OLD`/`NEW` in `RETURNING`, temporal `WITHOUT OVERLAPS` / `PERIOD` constraints. https://www.postgresql.org/docs/release/18.0/

What matters for school-os (analysis):
- `uuidv7()` gives time-ordered primary keys that are safe to create on the client too, which suits a sync engine.
- Zero needs logical replication (`wal_level=logical`, earlier note). On 19, a default `replica` server can turn it on without a restart, which removes one setup step for self-hosters.
- Temporal constraints fit enrolment periods, class membership and staff assignments ("a student is in one homeroom at a time").
- `OLD`/`NEW` in `RETURNING` makes audit-log writes (one authority for corrections) one statement.
- `pg_upgrade` keeping statistics and `REPACK CONCURRENTLY` make major upgrades and maintenance on a single-school box less disruptive.

### Extensions

| Extension | Status | Use in school-os |
|---|---|---|
| pgvector | 1.0.0 released 2026-12-08: iterative HNSW index scans on by default, async I/O for indexes. https://github.com/pgvector/pgvector/blob/master/CHANGELOG.md | AI search over lessons and resources, in the same database. |
| pg_cron | v1.6.8, 2026-09-08, PostgreSQL licence. https://github.com/citusdata/pg_cron | Not needed if pg-boss does cron (analysis). |
| pg_partman | v5.5.1, 2026-11-17. https://github.com/pgpartman/pg_partman | Partition audit and attendance logs on a large host; not needed for one school (analysis). |
| Row-level security | Core feature; see earlier note. | Tenant isolation on the shared host. |
| ParadeDB (pg_search) | v0.28.0, AGPL-3.0; BM25 full-text and vector search as a Postgres extension. https://github.com/paradedb/paradedb | Better search than built-in full text; AGPL extension inside an Apache/AGPL app needs a licence check. |

### Postgres-compatible newcomers

| Project | What it is (sourced) | Fit (analysis) |
|---|---|---|
| Neon | "open-source serverless Postgres", separates storage (pageserver, safekeepers) and compute; Apache-2.0. Last commit on main 2026-08-31. https://github.com/neondatabase/neon | Too heavy to self-host for one school; as a managed host for many schools it adds branching and scale-to-zero, but the open repo looks quiet. |
| OrioleDB | New storage engine as an extension; "public beta status… not recommended for production usage"; needs a patched PostgreSQL. v1.10.3. https://github.com/orioledb/orioledb | No. |
| PGlite | WASM Postgres in the browser, Node, Bun, Deno, "only 3mb gzipped". 0.6.3 (npm, 2026-12-08), Apache-2.0. https://github.com/electric-sql/pglite | Useful for fast tests (real Postgres in-process). As the browser store, 3 MB is heavy for Chromebooks; Zero and PowerSync use lighter stores (analysis). |
| Xata | "pure open-source… platform for self-hosting a large number of Postgres instances on top of Kubernetes": copy-on-write branching, scale-to-zero, HA, PITR. Apache-2.0; says "stable… used in production at large scale". https://github.com/xataio/xata | The best open option if the many-school host gives each school its own Postgres. Needs Kubernetes. |
| Nile | "Postgres re-engineered for multi-tenant apps", tenant virtualization; "We are in public preview". Apache-2.0. https://github.com/niledatabase/niledatabase | Interesting for tenants, but preview; not for student records yet. |

### Distributed SQL

- **CockroachDB:** the repo licence is now the proprietary "CockroachDB Software License"; you "will not operate the Software… without a License Key". https://github.com/cockroachdb/cockroach/blob/master/LICENSE Not usable inside a free, open-source product.
- **YugabyteDB:** core database Apache-2.0 (Postgres fork for YSQL), some components under Polyform Free Trial. v2026.1.3.2 (2026-12-01). https://github.com/yugabyte/yugabyte-db/blob/master/LICENSE.md
- **Relevance (analysis):** a school, or even hundreds, fits on single-primary Postgres with replicas. Distributed SQL only matters at a scale school-os will not reach, and it breaks the "one Docker image" goal.

**One school vs many (analysis):** one school = one Postgres container. Many schools = either one shared Postgres with `school_id` + RLS (earlier note's default) or one database per school on a fleet (Xata if Kubernetes is acceptable). Same code either way.

## 2. SQLite

- **Turso Database** (the Rust rewrite formerly called Limbo): MIT, v0.8.4 (2026-11-20), "compatible with SQLite" at SQL, file and C API level, "now with a Postgres frontend too" (experimental). https://github.com/tursodatabase/turso
  - The project says the Rust rewrite "replaces libSQL as our intended direction". Same README.
  - **Concurrent writes:** by default one writer; with `PRAGMA journal_mode = 'mvcc'` and `BEGIN CONCURRENT`, writers proceed in parallel and overlapping transactions get a conflict error and retry. https://docs.turso.tech/tursodb/concurrent-writes
  - **Status:** "Turso Database is production ready" except listed features. **Beta:** Turso Sync, CDC, concurrent writes on Turso Cloud. **Experimental:** multi-process access, materialized views. https://docs.turso.tech/feature-status
  - **Sync:** local database with `push()`/`pull()` to Turso Cloud; conflicts resolve as "last push wins". https://docs.turso.tech/sync/usage The built-in sync server in the `tursodb` CLI is "for development and testing without Turso Cloud". https://docs.turso.tech/sync/local-sync-server So self-hosted production sync is not offered.
- **libSQL:** last server release libsql-server-v0.24.32 (2025-02-14), repo still active. https://github.com/tursodatabase/libsql
- **Litestream:** v0.5.20 released 2026-12-08. https://github.com/benbjohnson/litestream Zero itself uses Litestream to back up its replica (deployment docs).
- **LiteFS:** still v0.5.14 (2025-04-22), beta (earlier note).
- **Cloudflare D1:** 10 GB per database, "cannot be further increased"; "designed for horizontal scale out across multiple, smaller (10 GB) databases, such as per-user, per-tenant"; 100,000 databases per account on Workers Paid. https://developers.cloudflare.com/d1/platform/limits/ **Durable Objects SQLite:** 10 GB per object. https://developers.cloudflare.com/durable-objects/platform/limits/

**Is SQLite-per-school serious now? (analysis)** Yes for load: a school is small, 10 GB is plenty, and Turso's MVCC removes the single-writer worry. But it loses what the current design leans on: RLS, pg-boss/Graphile Worker, Zero/Electric/PowerSync-from-Postgres, pgvector 1.0, and Postgres OAuth. Turso Sync is beta and cloud-only for production, and last-push-wins is the wrong rule for grades and records. Per-tenant migration fan-out is still yours to build (Turso multi-DB schemas deprecated, earlier note). Keep Postgres.

## 3. Sync engines

| Engine | Version, licence | Backend language | Permissions on the server | Notes |
|---|---|---|---|---|
| **Zero** (Rocicorp) | 1.12.0 (npm, 2026-11-12), Apache-2.0 | `zero-cache` is a Node service shipped as `rocicorp/zero` image. Your **query** endpoint returns Zero's query AST (TS helpers `handleQueryRequest`); your **mutate** endpoint "in any programming language" (protocol not yet documented). | Yes: clients send query name + args; the server "responds… with the authoritative ZQL. This prevents clients from reading arbitrary data and is the basis of permissions." Mutators run on the server in a transaction. | Single-node: one `zero-cache` container plus Postgres; scales to replication-manager + view-syncers. Keeps a SQLite replica (optimize disk IOPS), backs it up with Litestream. Multiple Zero "apps" can share one upstream database via App ID. https://zero.rocicorp.dev/docs/queries , https://zero.rocicorp.dev/docs/deployment , https://zero.rocicorp.dev/docs/zero-cache-config , mutators doc via Context7 |
| **Electric** | `@electric-sql/client` 1.5.28, Apache-2.0 | Any: Electric "does read-path sync" over HTTP and "does not do write-path sync"; writes go through your API. | Through your proxy or gatekeeper in front of Electric. | https://electric-sql.com/docs/guides/writes , https://electric-sql.com/docs/guides/auth |
| **PowerSync** | service v1.29.1 (2026-11-18), Apache-2.0; `@powersync/web` 2.7.1 | Any: you write a "write endpoint in your application backend"; service is Docker. | Sync streams decide what each user gets; writes are checked by your backend. | https://github.com/powersync-ja/powersync-service , https://docs.powersync.com/installation/app-backend-setup/writing-client-changes |
| **Convex** | `convex` 1.51.1; backend FSL-1.1-Apache-2.0 | TypeScript functions on the Convex backend only. | In your Convex functions. | Self-hosted builds "contain a beacon"; FSL is not OSI open source. https://github.com/get-convex/convex-backend |
| **InstantDB** | `@instantdb/core` 1.0.67, Apache-2.0 | Clojure sync server over one Postgres storing triples. | CEL-based permission rules. | Not your schema in your Postgres. https://github.com/instantdb/instant |
| **Triplit** | 1.0.50 (2025-07-31), AGPL-3.0 | TS server. | Yes (roles). | Quiet since Jan 2026. https://github.com/aspen-cloud/triplit |
| **LiveStore** | 0.5.1 (2026-11-23), Apache-2.0 | Your sync backend. | Your backend. | Event-sourced, pre-1.0. https://github.com/livestorejs/livestore |
| **Jazz** | 2.0.0-beta.8 (2026-12-07), MIT | "runs in your existing cloud as part of your backend". | "declarative permissions". | Beta, new API. https://github.com/garden-co/jazz |
| **Replicache** | 15.3.0 (2025-07-02) | Any backend. | Your backend. | "now in maintenance mode… open-sourced… no longer charge"; users "should migrate to Zero". https://replicache.dev/ |

**Non-TypeScript backend (analysis from the above):** PowerSync and Electric are language-neutral (HTTP/write endpoint in your API). Replicache is too but is frozen. Zero's mutate path can be in Go/Rust, but its query path assumes TypeScript, so a Go/Rust backend would still need a small TS sidecar for Zero.

**Server-enforced permissions:** Zero (server queries + server mutators), PowerSync (sync streams + your write endpoint), Electric (your proxy), InstantDB (CEL), Jazz (declarative). Zero is the only one where the same TypeScript code defines both what a role may read and how writes run, which suits "one authority for student records".

## 4. ORMs and query layers

TypeScript
- **Drizzle:** 0.45.4 stable (2026-10-08); `1.0.0-rc.6` on `rc`, Apache-2.0. https://registry.npmjs.org/drizzle-orm
- **Kysely:** 0.29.9 (2026-11-12); `0.30.0-beta.3` on `next`, MIT. https://registry.npmjs.org/kysely
- **Prisma:** 7.0.0 (2025-11-19) made the Rust-free, ESM Prisma Client the path forward and removed the Node-API `LibraryEngine`. https://github.com/prisma/prisma/releases/tag/7.0.0 Latest stable GitHub release 7.10.1 (2026-10-19), while npm `latest` points at `8.0.0-rc.42` (2026-12-08). https://registry.npmjs.org/prisma
- **MikroORM:** 7.2.13 (2026-11-27), MIT. https://github.com/mikro-orm/mikro-orm

Go
- **sqlc** v1.31.1 (2026-04-22), MIT: SQL in, typed Go out. https://github.com/sqlc-dev/sqlc
- **Ent** v0.14.6 (2026-03-23), Apache-2.0. https://github.com/ent/ent
- **Bun** v1.3.0 (2026-10-03), BSD-2-Clause. https://github.com/uptrace/bun

Rust
- **sqlx** 0.9.1 (crates.io, 2026-11-18), compile-time-checked SQL. https://crates.io/api/v1/crates/sqlx
- **SeaORM** 2.0.4 (2026-09-27). https://github.com/SeaQL/sea-orm
- **Diesel** v2.4.1 (2026-12-04). https://github.com/diesel-rs/diesel

Analysis: Drizzle still wins for TS (schema + RLS policies in TS, earlier note). For Go, sqlc (plain SQL files agents can read, typed output). For Rust, sqlx.

## 5. Job queues and durable workflows in the database

| Tool | Version, licence | Stack | Notes |
|---|---|---|---|
| pg-boss | 12.41.0 (2026-12-04), MIT | Node + Postgres | Earlier note. |
| Graphile Worker | 0.18.1 (2026-12-01), MIT | Node + Postgres | Earlier note. |
| River | v0.51.2 (2026-11-09), MPL-2.0 | Go; "backed by Postgres or SQLite"; clients for Java, JS/TS, Ruby, Rust, "fully cross-compatible — enqueue in one language and process in another"; transactional enqueue; web UI. | https://github.com/riverqueue/river |
| DBOS Transact | TS v5.7 (npm 5.7.0), Go v1.10.0, Python 3.7.0 (all 2026-11-24), MIT | Library; "durable workflows built on top of Postgres… entirely contained in this open-source library, there's no additional infrastructure". | https://github.com/dbos-inc/dbos-transact-ts |
| Hatchet | v0.123.4 (2026-12-07), MIT | Separate engine; Postgres, RabbitMQ optional; "Hatchet Lite" single image. SDKs Python, TS, Go, Ruby. | https://docs.hatchet.run/self-hosting |
| Inngest | v1.53.0, server SSPL with delayed Apache-2.0; SDKs Apache-2.0 | Separate server. | SSPL is not OSI open source. https://github.com/inngest/inngest/blob/main/LICENSE.md |
| Trigger.dev | v4.9.4 (2026-12-08), Apache-2.0 | Separate platform; Docker host for webapp, Postgres, Redis; guide asks 3+ vCPU / 6+ GB RAM for that machine. | https://trigger.dev/docs/self-hosting/docker |

Analysis: for one Docker image, in-process libraries (pg-boss, Graphile Worker, DBOS, River) beat separate engines (Hatchet, Inngest, Trigger.dev). DBOS adds durable multi-step workflows (checkpointed steps, recovery) that pg-boss lacks, in the same Postgres, and is the only one here with matching TS, Go and Python libraries.

## Verdict (analysis)

**Pick for school-os (TypeScript backend):** PostgreSQL 19 (18 is fine), Drizzle (move to 1.0 when it leaves RC), pg-boss for jobs and cron, Zero for sync. Nothing new beats this set:
- No Postgres-compatible newcomer is better for one Docker image; for the many-school host, keep shared-schema + RLS and look at Xata only if per-school databases become a requirement.
- SQLite-per-school (Turso, D1) is credible on load but loses RLS, the Postgres queues and the Postgres sync engines; Turso Sync is beta and cloud-only for production.
- Zero is still the best-fitting sync engine: server-defined queries and mutators as permissions, Postgres as the single authority, one extra container. Use `uuidv7()` keys.
- Worth a spike: **DBOS** in place of (or beside) pg-boss if multi-step jobs (imports, report cards, bulk messages) need durable recovery. **pgvector 1.0** for AI search later.
- Avoid: CockroachDB (licence key required), Convex and Inngest (source-available licences), OrioleDB and Nile (beta/preview), Replicache (maintenance mode).

**If the backend were Go:** PostgreSQL + sqlc + River (or DBOS Go) + **PowerSync** (writes through your Go API, permissions in sync streams and your handlers). Zero would need a TypeScript sidecar for its query endpoint, so it stops being the natural choice; Electric is the other option, with permissions in your proxy.

**If the backend were Rust:** PostgreSQL + sqlx + River's Rust client or a Postgres `SKIP LOCKED` queue + **PowerSync** (or Electric). Rust has the thinnest queue and workflow ecosystem here (no DBOS Rust library), which is a further reason to stay with TypeScript.

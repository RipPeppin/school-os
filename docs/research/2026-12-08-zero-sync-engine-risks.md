# Zero sync engine: risks for school-os v1, and what to do instead

Checked 2026-12-08. Question (school-os issue #15, "Offline and weak Wi-Fi: sync engine in v1 or not?"): what are the downsides and risks of Zero (Rocicorp), and should v1 use it, or plain requests with caching (TanStack Query + service worker)?

Builds on [2026-12-08-databases-and-sync-2026.md](2026-12-08-databases-and-sync-2026.md), which has the sync-engine comparison table (Zero 1.12.0, Electric, PowerSync, Convex and others), the Postgres 19 logical-replication change, and the non-TypeScript-backend analysis. Facts there are linked, not repeated.

Versions and dates come from the npm registry (`https://registry.npmjs.org/<package>`) and the GitHub API (`gh api repos/<owner>/<repo>`), read on 2026-12-08. Zero docs were read through Context7 (`/rocicorp/zero-docs`) and `oc raw` on zero.rocicorp.dev.

## Answer (short)

- **Do not use Zero in v1.** It does not do the one thing issue #15 is about. Zero **rejects writes while disconnected**: it only queues writes while it is still trying to connect. Its own docs say it is not a good fit if "you need to support offline writes or long periods offline". A teacher taking attendance on dropping Wi-Fi gets an offline error, not a queued write.
- **It also adds real FERPA work:** permissions are code filters in your query functions, not Postgres RLS. Permissions limit **rows, not columns** (column permissions are on the 2026 roadmap, not shipped). There is a second full copy of the synced tables in zero-cache's SQLite file and its Litestream backups. Synced data stays in IndexedDB on shared Chromebooks unless you call `zero.delete()` on logout.
- **Ops cost for a self-hoster:** one more Node service on a public WebSocket port, `wal_level=logical` and a replication slot, a fast disk, cookies shared across a subdomain, and an upgrade order to follow for every schema change.
- **Zero itself is solid:** 1.0 since 2026-03-24, Apache-2.0, a new minor about every month. The business risk is moderate: a small angel-funded company whose revenue is its hosted Cloud Zero (not yet fully public). It has already deprecated one product and put another into maintenance.
- **v1 instead:** oRPC + TanStack Query. Persist the query cache, and use persisted paused mutations with idempotency keys for the two or three flows that must survive bad Wi-Fi (attendance, grade entry, maybe incident notes). Use a service worker for the app shell and static assets only. Clear everything on logout. Use client-generated UUIDv7 IDs and keep business rules in plain server functions, so Zero, TanStack DB or PowerSync can be added later without a rewrite.
- **Revisit Zero (v2+)** when two things are true: school-os has live, many-user screens where instant sync clearly pays (shared gradebook, live attendance board), and Zero has shipped column permissions. **Never** use it as the offline story.

## Not verified

- **Zero memory/CPU footprint.** The deployment docs list bottlenecks but no RAM or CPU minimums. I did not run it.
- **Whether zero-cache can sit behind the same hostname on a path** (instead of a subdomain) for cookie auth. The docs describe only the subdomain + `Domain` cookie setup.
- **How deletions reach a device that never reconnects.** By design, a deleted row is removed from a client when that client next syncs (analysis). A device that never connects again keeps its IndexedDB copy until `zero.delete()` runs or the browser data is cleared. I found no doc stating this either way.
- **Cloud Zero prices.** The pricing section of zero.rocicorp.dev did not render in `oc`.
- **PowerSync self-hosted edition limits and its bucket-storage database needs.** I did not read the self-hosting pages; the pricing page lists a self-hosting option and an Enterprise tier.
- **Service worker tooling** (Workbox, vite-plugin-pwa) versions and behaviour were not checked.

## Sources

Zero
- npm registry, `@rocicorp/zero` (versions, dates, licence): https://registry.npmjs.org/@rocicorp/zero
- Repo (Apache-2.0, last push 2026-12-08): https://github.com/rocicorp/mono
- Status and roadmap: https://zero.rocicorp.dev/docs/status (source: https://github.com/rocicorp/zero-docs/blob/main/contents/docs/status.mdx)
- When to use: https://zero.rocicorp.dev/docs/when-to-use (https://github.com/rocicorp/zero-docs/blob/main/contents/docs/when-to-use.mdx)
- Connection status and offline: https://github.com/rocicorp/zero-docs/blob/main/contents/docs/connection.mdx
- Authentication, permissions, logout: https://zero.rocicorp.dev/docs/auth (https://github.com/rocicorp/zero-docs/blob/main/contents/docs/auth.mdx)
- Deployment: https://zero.rocicorp.dev/docs/deployment
- Connecting to Postgres: https://github.com/rocicorp/zero-docs/blob/main/contents/docs/connecting-to-postgres.mdx
- Postgres feature support, publications: https://github.com/rocicorp/zero-docs/blob/main/contents/docs/postgres-support.mdx
- Schema changes: https://github.com/rocicorp/zero-docs/blob/main/contents/docs/schema.mdx
- Queries and TTL: https://github.com/rocicorp/zero-docs/blob/main/contents/docs/queries.mdx
- Server ZQL with Drizzle: https://github.com/rocicorp/zero-docs/blob/main/contents/docs/server-zql.mdx ; drizzle-zero install: https://github.com/rocicorp/zero-docs/blob/main/contents/docs/install.mdx
- Open source and business model: https://zero.rocicorp.dev/docs/open-source
- Cloud Zero: https://zero.rocicorp.dev/docs/cloud-zero
- Rocicorp (team, investors, products): https://rocicorp.dev/ ; Replicache maintenance mode: https://replicache.dev/

Alternatives
- PowerSync: https://github.com/powersync-ja/powersync-service ; client architecture: https://docs.powersync.com/architecture/client-architecture ; Sync Streams: https://docs.powersync.com/sync/streams/overview ; pricing: https://www.powersync.com/pricing ; npm `@powersync/web`: https://registry.npmjs.org/@powersync/web
- Electric: https://github.com/electric-sql/electric ; writes guide: https://electric-sql.com/docs/guides/writes ; npm: https://registry.npmjs.org/@electric-sql/client
- TanStack DB: https://github.com/TanStack/db ; offline transactions README: https://github.com/TanStack/db/blob/main/packages/offline-transactions/README.md ; npm: https://registry.npmjs.org/@tanstack/db , https://registry.npmjs.org/@tanstack/offline-transactions
- TanStack Query mutations and offline persistence: https://github.com/tanstack/query/blob/main/docs/framework/react/guides/mutations.md ; network mode: https://github.com/tanstack/query/blob/main/docs/framework/react/guides/migrating-to-react-query-4.md ; npm: https://registry.npmjs.org/@tanstack/query-core

## 1. Version, stability, licence, business risk

- **Current version:** 1.12.0 on npm `latest` (2026-11-12). `canary` is 1.13.0-canary.11, and `head` builds publish several times a day. https://registry.npmjs.org/@rocicorp/zero
- **1.0:** 1.0.0 published 2026-03-24. Since then there have been 12 minor releases: 1.1 (03-27), 1.2 (04-03), 1.3 (04-11), 1.4 (04-30), 1.5 (05-13), 1.6 (06-04), 1.7 (06-29), 1.8 (07-13), 1.9 (08-14), 1.10 (10-09), 1.11 (10-16), 1.12 (11-12). Before 1.0, 0.25 (2025-11) and 0.26 (2026-02). https://registry.npmjs.org/@rocicorp/zero
- **Stated stability:** "As of March 2026, Zero is generally available and fully-supported." The team "cannot commit to _never_ introducing breaking changes", but its goal "is to keep the API very stable". The roadmap is "largely responsive", focused on bugs and performance. Planned for 2026: Cloud Zero "to full public availability", **column permissions**, and "Terabugs" (large-data work). https://zero.rocicorp.dev/docs/status
- **Version compatibility:** "Servers are compatible with any client of same major version, and with clients one major version back." For a major upgrade, deploy zero-cache first, then the frontend. https://zero.rocicorp.dev/docs/deployment
- **Licence:** "the Zero client and server are Apache-2 licensed". The company says it has "no plans to ever change the licensing of the core product". https://zero.rocicorp.dev/docs/open-source ; repo licence Apache-2.0: https://github.com/rocicorp/mono
- **Business model:** "We make money by running Zero as a service. We also have paid support options." The company "may build closed-source companion software". https://zero.rocicorp.dev/docs/open-source The docs recommend "deploying on Cloud Zero for most users", and sign-up is a form. https://zero.rocicorp.dev/docs/cloud-zero
- **Company:** Rocicorp, LLC is a "small team" "backed by a collection of well-known tech angels including Elad Gil, Bryan Baum, and Dylan Field". Its product list shows **Reflect (Deprecated)**. https://rocicorp.dev/ Replicache, its earlier sync product, is "now in maintenance mode", and users "should migrate to Zero". https://replicache.dev/

Risk reading (analysis): the code risk is low (Apache-2.0, active, 1.x API promise). The business risk is moderate. Revenue depends on a hosted service that is not yet fully public, the company is small and angel-funded, and it has twice moved users off a product. A school that self-hosts would not lose a running system if Rocicorp stopped. But school-os would inherit a complex engine (IVM query engine, replication manager) that its agents would have to maintain or replace.

## 2. How Zero works, in plain terms

- **Postgres is the source of truth.** Zero needs Postgres 15+ with logical replication. https://github.com/rocicorp/zero-docs/blob/main/contents/docs/connecting-to-postgres.mdx
- **zero-cache** is a separate server. It reads Postgres's change stream and keeps "a replica of your database (at least the subset you want to be syncable to clients) in a SQLite database owned by zero-cache". https://zero.rocicorp.dev/docs/when-to-use It has two roles: a _replication-manager_ ("bridge between the Postgres replication stream and view-syncers") and one or more _view-syncers_ ("serving client queries using a SQLite replica"). On a small site both run in one process. https://zero.rocicorp.dev/docs/deployment
- **Queries:** the client asks for a named query with arguments. Your TypeScript API endpoint turns that into the real query (with the user's permission filter), and zero-cache keeps the result in sync, pushing small diffs ("hydrate once, then incrementally push diffs"). https://zero.rocicorp.dev/docs/deployment ; query endpoint details in the earlier note.
- **Client store:** synced rows are kept in the browser's IndexedDB (`kvStore.kind` is `'idb'`, or `'mem'` if IndexedDB is missing or fails). https://github.com/rocicorp/zero-docs/blob/main/contents/docs/connection.mdx Unused queries expire after a TTL (default 5 minutes; `preload()` queries in practice never expire). https://github.com/rocicorp/zero-docs/blob/main/contents/docs/queries.mdx
- **Writes (custom mutators):** a mutator runs once on the client (instant UI), then again on your server inside a database transaction. The server result wins. A server mutator can use Drizzle through `tx.dbTransaction.wrappedTransaction`. https://github.com/rocicorp/zero-docs/blob/main/contents/docs/server-zql.mdx

## 3. Operational cost for a one-box school

- **Extra service:** `zero-cache` in the Compose file. View-syncers "must be publicly reachable by clients on port 4848" over WebSockets. The replication-manager port 4849 must never be exposed, and `ZERO_CHANGE_STREAMER_SECRET` should be set. https://zero.rocicorp.dev/docs/deployment
- **Postgres settings:** `wal_level` "has to be set to `logical`", followed by a restart. https://github.com/rocicorp/zero-docs/blob/main/contents/docs/connecting-to-postgres.mdx On Postgres 19 the restart is no longer needed when starting from `replica` (earlier note). Zero "sets up a logical replication slot". Same page.
  - Risk (analysis, general Postgres behaviour): a replication slot keeps WAL until its consumer reads it. If zero-cache is down for days, WAL piles up on the school's small disk unless `max_slot_wal_keep_size` is set. https://www.postgresql.org/docs/current/runtime-config-replication.html
- **Disk and speed:** the query engine is "built assuming very fast local access to this replica (i.e., attached NVMe)". Zero is recommended "for use with datasets less than 100GB". https://zero.rocicorp.dev/docs/when-to-use "You want to optimize disk IOPS for the serving replica". https://zero.rocicorp.dev/docs/deployment One school's data is far under 100 GB (analysis), but cheap VPS or old-PC disks are not NVMe.
- **RAM/CPU:** no minimums are published. View-syncers "keep hydrated query pipelines in memory". Each client group "has its own pipelines; CPU and memory per group limits how many can be 'fast' at once". "Node is single-threaded, one client group can technically starve other groups." https://zero.rocicorp.dev/docs/deployment
- **Backups:** the replica can be backed up with Litestream to S3 (`ZERO_LITESTREAM_BACKUP_URL`). If the replica is missing, it resyncs from Postgres on start. https://zero.rocicorp.dev/docs/deployment For school-os this means the Postgres backup stays the only backup that matters. The replica can be thrown away, but if a school turns on Litestream, that is **another copy of student data** to protect and to cover with deletion rules (analysis).
- **Upgrades:** upgrade the replication-manager first, then the view-syncers. "Rolling out Zero version changes and schema changes together is complicated because both require specific ordering." https://zero.rocicorp.dev/docs/deployment Every schema change follows expand/contract order: add column = "DB → (wait) → API → Client"; remove = "Client (maybe wait for app update) → API → DB"; rename = add new + migrate, then remove old. https://github.com/rocicorp/zero-docs/blob/main/contents/docs/schema.mdx For an auto-updating self-hosted product, school-os would have to encode this order in its updater (analysis).
- **Cookie auth:** zero-cache must get the app's cookies. The docs say to run zero-cache "on a subdomain of your main site" and set cookies with `Domain` on the root domain. Do not use `SameSite=None` (Cross-Site WebSocket Hijacking risk). https://zero.rocicorp.dev/docs/auth For a school on one hostname or a LAN IP, this is an extra DNS/TLS step (analysis; see Not verified).
- **Horizontal scale:** the single node "can take you surprisingly far". Beyond that you split into one replication-manager plus N view-syncers, with sticky sessions so clients keep warm state. https://zero.rocicorp.dev/docs/deployment Not needed at 100–500 users (analysis).

## 4. Permissions and security

- **No RLS.** "Zero does not have (or need) a first-class permission system like RLS." You authenticate in your query and mutator endpoints and build a `Context`. Read permissions are "filter-based": a query that a user may not see should "return a query that matches no rows". https://zero.rocicorp.dev/docs/auth
  - Consequence (analysis): zero-cache reads its own SQLite replica, not Postgres as the user, so **Postgres RLS policies do not protect Zero reads**. School-os would need its per-role rules in two places (RLS or oRPC checks for the API, ZQL filters for Zero), or move everything to ZQL. Two copies of FERPA rules is the main design risk.
- **Rows only, not columns.** "Currently, Permissions can limit which tables and rows can be replicated to the client. In the near future, you'll also be able to use Permissions to limit syncing individual columns. Until then, you will need to create a publication to control which columns are synced to zero-cache." https://github.com/rocicorp/zero-docs/blob/main/contents/docs/postgres-support.mdx Column permissions are a 2026 roadmap item. https://zero.rocicorp.dev/docs/status
  - Consequence (analysis): if a teacher may see a student row, they get every published column of it. Sensitive fields (health notes, IEP flags, custody notes, discipline) would have to live in separate tables with their own row filters, or be left out of the publication and served only by the API.
- **Second copy of data on the server:** the zero-cache replica holds every published table. https://zero.rocicorp.dev/docs/when-to-use Encryption at rest, backup and deletion scope must cover it (analysis).
- **Data on the device:** synced data persists in IndexedDB, separated per `userID` for fast account switching. Users "can just open the folder where the data is stored and look inside it". `kvStore: 'mem'` keeps data in memory only, "cleared on full reloads and browser restarts". https://zero.rocicorp.dev/docs/auth
- **Logout:** "If you do nothing, the synced data will be left on the device… indefinitely". `await zero.delete()` "immediately closes the Zero instance and deletes all data from the browser's IndexedDB database". https://zero.rocicorp.dev/docs/auth On shared Chromebooks, a student who closes the lid without logging out leaves the data behind. Safe options are `kvStore: 'mem'` on shared devices or Chromebook guest/ephemeral mode (analysis).
- **Tab sharing:** tabs share a "client group" keyed by a random `clientGroupID` that "could be stolen with XSS or leaked in logs". Pass the server-verified `userID` and turn on `ZERO_AUTH_REQUIRE_SERVER_USER_ID`. https://zero.rocicorp.dev/docs/auth

## 5. Offline: reads only, no offline writes

- "Zero does not support offline writes. When the client is in the `disconnected`, `error`, or `needs-auth` states, reads from synced data continue to work, but writes are rejected." While `initializing` or `connecting`, writes are "queued". https://github.com/rocicorp/zero-docs/blob/main/contents/docs/connection.mdx
- After `disconnectTimeoutMs` in `connecting`, Zero moves to `disconnected` and retries every 5 seconds. A tab hidden for 5 minutes (default) also disconnects. Same page.
- The docs tell apps to block input while offline, e.g. "a modal overlay that covers the entire screen and tells the user to reconnect", because users "can lose work". Same page.
- Zero's reason is that offline conflicts, broken constraints and changed auth rules cannot be resolved automatically. Same page. "Zero is not local-first." https://zero.rocicorp.dev/docs/when-to-use
- **Reconnect and conflicts:** writes made while connected are re-run on the server, and the server result wins (section 2). No merge happens because no offline writes are accepted.

What this means for weak school Wi-Fi (analysis): Zero helps with **short blips** (writes queue while reconnecting, reads come from the local copy and feel instant). It does not help with a classroom dead spot or a Wi-Fi outage. For attendance, writes are refused and the docs suggest a full-screen block. That is worse than a well-built plain app with a persisted outbox.

## 6. Lock-in

- **TypeScript only on the client:** "Zero is written in TypeScript and only supports TypeScript clients." https://zero.rocicorp.dev/docs/when-to-use
- **TypeScript on the server for queries** (in practice). Mutate can be any language (earlier note).
- **Drizzle works:** `drizzle-zero generate` builds the Zero schema from the Drizzle schema. Server mutators can write through Drizzle. https://github.com/rocicorp/zero-docs/blob/main/contents/docs/install.mdx , https://github.com/rocicorp/zero-docs/blob/main/contents/docs/server-zql.mdx
- **Migrations:** Drizzle migrations still own the database, but every change must follow Zero's expand/contract deploy order (section 3).
- Lock-in reading (analysis): the database stays plain Postgres, which is good. But the UI code (`useQuery` with ZQL, mutators) and the permission rules (ZQL filters) are Zero-specific, so removing Zero later means rewriting the read layer and permissions. That is why v1 should not take on Zero for speculative benefit.

## 7. Alternatives, same questions

| | Version, licence (2026-12-08) | Offline writes | Permissions | Extra ops | Fit for school-os v1 (analysis) |
|---|---|---|---|---|---|
| **Zero** | 1.12.0, Apache-2.0, 1.0 since 2026-03 | **No** (queued only while connecting) | ZQL filters in your TS API; rows, not columns | zero-cache service, logical replication, fast disk | No for v1 |
| **PowerSync** | service v1.29.1 (2026-11-18), Apache-2.0 repo; `@powersync/web` 2.7.1 | **Yes**: clients always read the local SQLite "regardless of whether the user is online or offline"; writes go to an upload queue (`ps_crud`) sent to your backend. https://docs.powersync.com/architecture/client-architecture | Sync Streams: YAML SQL-like queries pick "tables and columns" and filter rows by `auth.user_id()` etc. https://docs.powersync.com/sync/streams/overview Writes checked by your backend (earlier note) | PowerSync service in Docker, logical replication; bucket storage not checked | Strongest offline option; column-level selection is built in. Consider for v2 if real offline is required. |
| **Electric** | `@electric-sql/client` 1.5.28, Apache-2.0 | Not itself: read-path sync; the writes guide offers online, optimistic and "through-the-database" patterns. https://electric-sql.com/docs/guides/writes | Your proxy in front of Electric (earlier note) | Electric service, logical replication | No for v1 |
| **TanStack DB** | `@tanstack/db` 1.0.0-rc.1.7 (2026-12-02), MIT; `@tanstack/offline-transactions` 1.2.1 | **Yes** via offline-transactions: "a durable outbox", retries with backoff, multi-tab leader election, FIFO, IndexedDB with localStorage fallback. https://github.com/TanStack/db/blob/main/packages/offline-transactions/README.md | Whatever your API enforces (it is a client store) | None on the server | Promising, but still RC. It has Query, Electric and PowerSync collections (npm `@tanstack/*-db-collection`), so it can sit on top of oRPC first and switch sync source later. Watch for 1.0. |
| **TanStack Query + service worker** | `@tanstack/query-core` 5.108.7, MIT | **Yes, basic**: paused mutations persist with `persistQueryClient` and resume with `resumePausedMutations()`, if a default `mutationFn` is registered with `setMutationDefaults`. https://github.com/tanstack/query/blob/main/docs/framework/react/guides/mutations.md `networkMode: 'offlineFirst'` is available. https://github.com/tanstack/query/blob/main/docs/framework/react/guides/migrating-to-react-query-4.md | Your oRPC API + Postgres RLS: one place for rules | None | **Yes for v1** |

## 8. Recommendation

**v1: no sync engine. Plain oRPC requests with TanStack Query, plus a small, deliberate offline layer.**

1. **Reads:** TanStack Query with sensible `staleTime`, so pages render from cache at once on slow Wi-Fi. Persist the cache to IndexedDB **only on staff devices** and only for the data a teacher needs in class (today's rosters, timetable). Never persist on shared student Chromebooks. (Analysis; the persister API is in the TanStack Query docs above.)
2. **Writes that must survive bad Wi-Fi** (attendance first, then grade entry): use persisted paused mutations with `setMutationDefaults`, a client-generated UUIDv7 ID and an idempotency key, so a retried write cannot double-post. Show a visible "3 changes waiting to send" badge. Use server-wins with a clear message on conflict. Keep this to two or three flows.
3. **Service worker:** cache the app shell and static assets so the app opens with no network. Do **not** cache API responses holding student data in the service worker cache.
4. **Logout and shared devices:** clear the TanStack Query cache, the persisted mutations and IndexedDB on logout. Expire persisted data after a short time (e.g. end of school day).
5. **Keep the door open:** one permission authority (Postgres RLS + oRPC). Business rules live in plain server functions that a future Zero mutator, PowerSync upload handler or TanStack DB `mutationFn` can call. Use UUIDv7 primary keys made on the client.

**Zero later, if ever:** reconsider Zero for v2+ only for live multi-user screens, and only after column permissions ship and school-os has decided how ZQL filters and RLS stay one source of truth. If real offline (hours, not seconds) becomes a requirement, look at **PowerSync** or **TanStack DB + offline-transactions** instead. Zero's docs rule it out for that use.

# Can TanStack (Start) be the school-os server?

Checked 2026-12-08. Question (school-os issue #6, backend choice): "Does TanStack have a solution for all these server things, or no?" The needs are per-school SAML/OIDC + Google sign-in, PostgreSQL row-level security, background jobs without Redis, a typed public API (OpenAPI) for AI agents and outside tools, modules that load only for the people who need them, and an installable, offline-ish web app.

Builds on [2026-12-08-typescript-fullstack-options.md](2026-12-08-typescript-fullstack-options.md) (TanStack Start as a "web layer", snapshot of versions), [2026-12-08-frontend-and-mobile-options.md](2026-12-08-frontend-and-mobile-options.md) (keep TanStack Router), [2026-12-08-school-platform-backend-stack.md](2026-12-08-school-platform-backend-stack.md) (oRPC, Better Auth SSO, pg-boss) and [2026-12-08-databases-and-sync-2026.md](2026-12-08-databases-and-sync-2026.md) (Zero). Facts there are linked, not repeated.

## Answer

- **No.** TanStack Start is a stable web server layer: SSR, server functions, server routes (raw HTTP endpoints), middleware and deploy builds. It has **no** auth, ORM, database, background jobs, OpenAPI, realtime or multi-tenancy. Its own docs send you to other libraries for each of these.
- **Start server functions are internal RPC, not a public API.** The docs say they are "meant to be called by your TanStack Start application", are "same-origin RPC endpoints", and "If you need an endpoint that can be called from outside your Start app, use server routes instead." So server functions cannot replace oRPC's OpenAPI/MCP output.
- **Start can replace Hono as the HTTP host**, because oRPC, Better Auth and Zero all mount inside a Start server route with official docs or a first-party example. Rocicorp's own sample app `ztunes` is exactly Zero + TanStack Start + Drizzle + Better Auth.
- **Recommendation:** keep oRPC + Zod + Drizzle + Better Auth + pg-boss + Zero. Keep Hono for now (API-only server, SPA client). Revisit "Start as host, oRPC inside it" only if school-os needs SSR pages (for example public admissions pages). Details in "Recommendation (analysis)".

## Not verified

- **Server function stability over versions.** I did not test whether server function IDs stay the same between builds by default; the docs make custom IDs "experimental".
- **pg-boss inside a Start/Nitro process.** Not tested. A long-running worker can run as a second Node process from the same codebase either way; I did not check whether Nitro's Node preset suits an in-process worker.
- **WebSockets in Start.** The Start docs I read do not mention WebSockets; I did not check Nitro's WebSocket support. Zero uses its own `zero-cache` server, so this matters less.
- **Hono inside Start.** No official Hono or TanStack page shows it. It should work because both use the Fetch API (call `app.fetch(request)` from a Start server route), but I did not build it. (Analysis.)
- **TanStack DB + Zero.** TanStack DB has no Zero collection; I did not check Zero's docs for a planned one.

## Sources

- TanStack Start overview: https://github.com/TanStack/router/blob/main/docs/start/framework/react/overview.md
- Server functions: https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/server-functions.md (rendered: https://tanstack.com/start/latest/docs/framework/react/guide/server-functions)
- Server routes: https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/server-routes.md
- Middleware: https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/middleware.md
- Hosting: https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/hosting.md
- SPA mode: https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/spa-mode.md
- Databases: https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/databases.md
- Authentication overview: https://github.com/TanStack/router/blob/main/docs/start/framework/react/guide/authentication-overview.md
- Comparison with Next.js / React Router: https://github.com/TanStack/router/blob/main/docs/start/framework/react/comparison.md
- Start guide index (no jobs, OpenAPI, WebSocket or ORM guide): https://github.com/TanStack/router/tree/main/docs/start/framework/react/guide
- oRPC TanStack Start adapter: https://github.com/dinwwwh/orpc/blob/main/apps/content/docs/adapters/tanstack-start.mdx (rendered: https://orpc.dev/docs/adapters/tanstack-start). The repo `unnoq/orpc` now redirects to `dinwwwh/orpc`.
- Better Auth TanStack Start integration: https://github.com/better-auth/better-auth/blob/main/docs/content/docs/integrations/tanstack.mdx (rendered: https://www.better-auth.com/docs/integrations/tanstack)
- Rocicorp ztunes (Zero + TanStack Start + Drizzle + Better Auth): https://github.com/rocicorp/ztunes ; its Zero endpoints: https://github.com/rocicorp/ztunes/tree/main/app/routes/api
- TanStack DB packages and collections: https://github.com/TanStack/db/tree/main/packages ; https://github.com/TanStack/db/tree/main/docs/collections ; overview: https://github.com/TanStack/db/blob/main/docs/overview.md
- npm registry (versions on 2026-12-08): `@tanstack/react-start`, `@tanstack/db`, `@tanstack/react-db`, `@tanstack/react-query`, `@tanstack/react-form`, `@tanstack/react-table`, `@orpc/server`, `better-auth`
- GitHub releases: https://github.com/TanStack/router/releases ; https://github.com/TanStack/db/releases ; https://github.com/better-auth/better-auth/releases

## 1. TanStack Start: what it is today

- **Version and stability:** `@tanstack/react-start` 1.170.1 (npm, 2026-12-05). The overview says: "TanStack Start is stable." React Server Components "are available as an experimental feature". Builds with Vite or Rsbuild.
- **What the server side provides:**
  - **Server functions** (`createServerFn`, GET or POST, with a validator for typed input). Called from loaders, components or TanStack Query.
  - **Server routes**: `createFileRoute('/hello')({ server: { handlers: { GET, POST, ANY } } })` returning a Web `Response`. They live in `src/routes` next to page routes.
  - **Middleware**: two kinds, "request middleware" (all server requests, including SSR and server routes) and "server function middleware" (adds input validation and client-side steps). The docs list authentication, authorization, logging, CSP and observability as uses.
  - **SSR, streaming, selective SSR, static prerendering, ISR, and SPA mode.** SPA mode ships a prerendered shell and still allows server functions and server routes.
  - **Deploy targets:** Cloudflare Workers, Netlify, Railway (partners), Vercel, Node.js/Docker, Bun, and anything Nitro supports. The docs warn the `nitro/vite` plugin "is still under active development". Node.js/Docker runs as `node .output/server/index.mjs` (Vite) or a fetch handler (Rsbuild).
- **What it does not provide** (none of these has a guide in the Start docs, checked against the guide index):
  - **Auth.** The authentication overview lists partner services (WorkOS, Clerk) and libraries (Better Auth, Auth.js). Start supplies the session and route-guard patterns only.
  - **ORM or database.** The databases guide says Start "is designed to work with any database provider": you call your own client from a server function or server route. It recommends hosted partners (Neon, Convex).
  - **Background jobs, cron, queues.** No guide.
  - **OpenAPI or MCP output.** No guide; server functions are not described by any schema document.
  - **Realtime / WebSockets.** No guide (see Not verified).
  - **Multi-tenancy or row-level security.** Not mentioned. The comparison page adds: "Type inference helps callers write valid code. It does not validate an incoming HTTP request or authorize access to a record."

## 2. Are server functions a public, typed API?

No. From the server functions guide:

- "Server functions are meant to be called by your TanStack Start application… If you need an endpoint that can be called from outside your Start app, use server routes instead."
- "Server functions are same-origin RPC endpoints for your application. Browser requests to server functions should come from the same origin, verified with Fetch Metadata (`Sec-Fetch-Site`), `Origin`, or `Referer` headers. Use server routes for public APIs."
- The URL is `/_serverFn/<id>`. The ID is generated at build time; you can set your own with `generateFunctionId`, but "this customization is **experimental** and subject to change".
- Start handles serialization itself (its own format, plus `FormData` for POST), so a Go or Rust tool would have to copy that wire format. There is no schema or OpenAPI document.

Server routes can be called from outside, but they are plain `Request → Response` handlers: no typed client, no validation, no OpenAPI by themselves. You would add oRPC (or Hono) inside one to get those.

## 3. Does it replace Hono, oRPC, or combine with them?

| Piece | Combine with Start? | Evidence |
|---|---|---|
| **oRPC** | Yes, official adapter. Mount any oRPC handler (`RPCHandler` or `OpenAPIHandler`) in a catch-all server route `src/routes/api/rpc.$.ts` with an `ANY` handler; use `createIsomorphicFn` so SSR calls procedures directly without HTTP. | oRPC TanStack Start adapter page |
| **Better Auth** | Yes, official integration. Mount `auth.handler(request)` at `src/routes/api/auth/$.ts`; add the `tanstackStartCookies()` plugin (last in the list) so server-side calls can set cookies; read sessions in server functions. A Better Auth CLI scaffolds a Start project. | Better Auth TanStack Start page |
| **Zero** | Yes, first-party example. `ztunes` serves Zero's `/api/zero/query` and `/api/zero/mutate` and Better Auth's `/api/auth/$` as Start server routes, with `drizzle-zero` generating the Zero schema from Drizzle. It pins `@rocicorp/zero` 1.12.0 and `@tanstack/react-start` 1.168.60. | rocicorp/ztunes |
| **Hono** | Probably, not documented. Both are Fetch-API based. | See Not verified |
| **Server functions vs oRPC** | Overlap only for calls from the school-os web app. oRPC also gives OpenAPI, MCP and a typed client for outside callers. | Sections 2 and above |

So Start can be the **HTTP host** instead of Hono. It cannot be the **API layer** instead of oRPC if school-os wants a documented API for agents and other tools.

## 4. Other TanStack pieces for the data layer

| Library | Version (npm, 2026-12-08) | Maturity | Relevance to school-os |
|---|---|---|---|
| TanStack Query | `@tanstack/react-query` 5.108.7 | Stable v5 | Server-state cache; oRPC has a TanStack Query integration (see backend note). Still needed for non-Zero calls. |
| TanStack DB | `@tanstack/db` / `@tanstack/react-db` 1.0.0-rc.1.7 | **Release candidate** (docs have "Migrating to the 1.0 RC") | Client-side reactive collections and live queries. Collections exist for Electric, PowerSync, Convex, Supabase, Neon realtime, RxDB, TrailBase, TanStack Query, IndexedDB and SQLite persistence, plus offline transactions. **No Zero collection.** With Zero, Zero's own queries already do this job, so TanStack DB would duplicate it. (Analysis.) |
| TanStack Form | `@tanstack/react-form` 1.33.6 | Stable v1 | Typed forms; works with Zod. Client-only, unrelated to the server choice. |
| TanStack Table | `@tanstack/react-table` 9.3.1 | Stable v9 | Gradebook and roster grids. Client-only. |
| TanStack Router | 1.17x (see frontend note) | Stable | Already chosen. Start "relies 100% on TanStack Router". |

None of these adds auth, jobs, OpenAPI or tenancy.

## 5. Need by need

| Need | TanStack covers it? | What fills the gap |
|---|---|---|
| HTTP server, routing of API endpoints | **Yes** (Start server routes, middleware, Node/Docker build) | Or Hono, as now |
| SSR / public pages | **Yes** (Start SSR, prerendering, ISR) | Not needed for a logged-in SPA |
| Typed calls from the web app | **Yes** (server functions) | Or oRPC client |
| Public typed API, OpenAPI, MCP tools for agents and Go/Rust tools | **No** (server functions are same-origin only) | oRPC `OpenAPIHandler` + MCP, mounted in Hono or a Start server route |
| Per-school SAML/OIDC + Google sign-in | **No** (lists Better Auth, Auth.js, WorkOS, Clerk) | Better Auth + SSO plugin (official Start integration) |
| PostgreSQL, ORM, migrations | **No** ("any database provider") | Drizzle |
| Row-level security / multi-tenancy | **No** | Postgres RLS set per request in middleware + Better Auth organizations |
| Background jobs without Redis | **No** | pg-boss (separate worker process) |
| Realtime / sync / offline-ish | **Partly** (TanStack DB RC, no Zero collection) | Zero (zero-cache); service worker for install/offline shell |
| Modules load only for people who need them | **Yes, on the client** (Router automatic code splitting, see frontend note) | Server-side module registry is school-os's own code either way |
| Installable web app (PWA) | **No** (no PWA guide) | Web app manifest + service worker (for example Vite PWA plugin) |
| Input validation | **Yes** (server function validator) | Zod either way |

## Recommendation (analysis)

Keep the current lean: oRPC + Zod for the API, Drizzle, Better Auth, pg-boss and Zero, with TanStack Router, Query, Form and Table on the client. TanStack Start does not remove any of those, because it has no auth, database, jobs, OpenAPI or tenancy, and its server functions are deliberately same-origin RPC that agents and Go/Rust tools should not call. The only real choice is the HTTP host. While school-os is a logged-in SPA on one server, Hono is the smaller and better-documented host for oRPC, Better Auth and Zero's endpoints, and it keeps the API process free of SSR and build-plugin coupling. If school-os later needs server-rendered pages (public admissions or a school's public site), move the host to TanStack Start: mount the same oRPC router, Better Auth handler and Zero endpoints in Start server routes (all three have official docs or a first-party example), and use server functions only for page-only glue, never for anything an outside tool calls. Do not adopt TanStack DB while Zero is the sync engine; re-check after TanStack DB 1.0 if Zero is ever dropped.

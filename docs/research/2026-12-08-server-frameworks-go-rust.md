# Batteries-included server frameworks in Go and Rust (and others) for school-os

Checked 2026-12-08. Question (GitHub issue Today20092/school-os#21): does Laravel have a Go version; which frameworks in compiled languages cover most of the school-os server (routing, validation, auth with Google OAuth/OIDC/SAML, ORM and migrations, queues, mail, realtime, multi-tenancy, testing); and does Go or Rust beat the current TypeScript lean (Hono, oRPC, Zod, Drizzle, PostgreSQL, pg-boss, Better Auth, React + TanStack Router, Zero)?

Builds on [2026-12-08-school-platform-backend-stack.md](2026-12-08-school-platform-backend-stack.md) (language comparison, TS domain libraries, SWE-bench Multilingual, MultiPL-E, Aider) and [2026-12-08-laravel-rust-ui-sdk-oxc.md](2026-12-08-laravel-rust-ui-sdk-oxc.md) (Laravel Rust features, Rust crates for OIDC, SAML, iCal, PDF, LTI). Facts there are linked, not repeated.

## Not verified

- **Laravel Go doc coverage.** I read the launch post and the Go docs pages for Inertia, social login, authentication, authorization, database, models, queues, packages, broadcasting and deployment. None mention SAML, multi-tenancy or a Go-to-TypeScript type generator. Other pages were not read, so absence is likely, not proven.
- **Laravel's benchmark numbers** (throughput, build times) are the vendor's own, run on its own cloud and an M4 laptop. Not reproduced. Nothing was built here (C: is short on space).
- **Memory and image size for Go vs Rust servers.** No first-party figure found for these frameworks; statements below are marked analysis.
- **LLM benchmarks** compare different task sets per language, so a language's score mixes language and task difficulty. The Multi-SWE-bench per-language table was read through the paper's own summary text, not cell by cell. Aider polyglot per-language results were not found.
- **Go and Rust LTI 1.3 platform-side libraries.** Found by GitHub search only; code not read.
- **Encore realtime (streaming APIs) in Go, Gleam web stack, ASP.NET Core SAML/tenancy options, Ash authentication** were not checked in docs; mentioned only where marked.
- **Zero custom mutate endpoint in another language.** Zero says it is possible but undocumented; not tried.

## Answer

1. **Laravel Go exists.** Laravel released Laravel Go in beta on 2026-12-02, the day after Laravel Rust. Same feature set, built on Go's standard `net/http`. MIT, v0.3.0 today. https://laravel.com/blog/introducing-laravel-for-go , https://github.com/laravel/go
2. **No Go or Rust framework removes TypeScript.** Laravel Go, Laravel Rust and Loco all pair with a React + TypeScript frontend (Inertia or a separate app). Zero's client-side mutators and queries are TypeScript, so a Go or Rust server means writing each mutator twice (TS for the browser, Go/Rust for the server) or keeping a small TS service for Zero anyway.
3. **None of the compiled-language frameworks has SAML built in, and only Loco (Rust, opt-in row-level) and Ash (Elixir) document multi-tenancy.** Better Auth's SSO plugin already gives the TS lean OIDC and SAML per organization (see the backend note).
4. **Go vs Rust:** Go builds faster and smaller-on-disk, has Google's official client for Classroom and Calendar, and an active SAML library. Rust has stronger compile-time guarantees but slow builds (Laravel's own data: Laravel Rust cold Cloud build median 3m 1s vs Laravel Go 1m 4s) and a pre-1.0 SAML crate. Agent-correctness benchmarks do not clearly favour either over TypeScript.
5. **Verdict (analysis, at the end):** keep the TypeScript lean. If the project ever moves to a compiled server, Laravel Go is the one to watch, not Rust.

## Sources

- Laravel Go launch post (2026-12-02): https://laravel.com/blog/introducing-laravel-for-go
- Laravel Go docs: https://laravel.com/go/docs ; https://laravel.com/go/docs/inertia ; https://laravel.com/go/docs/social-login ; https://laravel.com/go/docs/queues ; https://laravel.com/go/docs/models ; https://laravel.com/go/docs/packages ; https://laravel.com/go/docs/broadcasting ; https://laravel.com/go/docs/authorization ; https://laravel.com/go/docs/deployment
- Laravel Go repos: https://github.com/laravel/go , https://github.com/laravel/go-framework
- Laravel Rust repos and crate: https://github.com/laravel/rust , https://github.com/laravel/rust-framework , https://crates.io/api/v1/crates/laravel-rust
- Laravel benchmark (edited 2026-12-03 to add Laravel Go): https://laravel.com/blog/laravel-rust-benchmark
- GitHub REST API (stars, licence, releases, commits, contributors), read 2026-12-08: https://api.github.com/repos/{owner}/{repo}
- crates.io API: https://crates.io/api/v1/crates/{name} (loco-rs, sea-orm, sqlx, axum, leptos, dioxus, samael, openidconnect, icalendar, printpdf, typst, google-cloud-storage, google-calendar3, yup-oauth2, atomic-lti)
- Loco: https://github.com/loco-rs/loco (README; `src/model/tenant.rs`; `website/src/content/blog/loco-1-2-0.md`; `src/auth/oauth/`)
- Encore: https://github.com/encoredev/encore (README) ; client generation https://encore.dev/docs/go/cli/client-generation
- PocketBase: https://github.com/pocketbase/pocketbase (README, archived) ; https://pocketbase.io/
- Buffalo: https://github.com/gobuffalo/buffalo ; Goravel: https://github.com/goravel/framework
- Zero: https://zero.rocicorp.dev/docs/mutators ; https://zero.rocicorp.dev/docs/queries ; source https://github.com/rocicorp/mono ; npm https://registry.npmjs.org/@rocicorp/zero/latest
- Multi-SWE-bench: https://arxiv.org/abs/2504.02605 ; https://arxiv.org/html/2504.02605v1
- Rust compiler performance survey 2025: https://blog.rust-lang.org/2025/09/10/rust-compiler-performance-survey-2025-results/
- Go FAQ (binary size): https://go.dev/doc/faq ; Go spec (zero values): https://go.dev/ref/spec ; Rust book (`Option`): https://doc.rust-lang.org/book/ch06-01-defining-an-enum.html
- Google APIs: https://github.com/googleapis/google-api-go-client (`classroom/v1`, `calendar/v3`) ; https://github.com/googleapis/google-cloud-rust (README) ; https://github.com/Byron/google-apis-rs (`gen/classroom1`, `gen/calendar3`)
- Go libraries: https://github.com/crewjam/saml , https://github.com/russellhaering/gosaml2 , https://github.com/coreos/go-oidc , https://github.com/markbates/goth , https://github.com/johnfercher/maroto , https://github.com/go-pdf/fpdf , https://github.com/arran4/golang-ical , https://github.com/gotenberg/gotenberg , https://github.com/meitner-se/go-lti
- Elixir: https://hexdocs.pm/elixir/gradual-set-theoretic-types.html ; Ash multitenancy https://hexdocs.pm/ash/multitenancy.html ; https://github.com/ash-project/ash ; https://github.com/ash-project/ash_typescript ; https://github.com/inertiajs/inertia-phoenix ; https://github.com/phoenixframework/phoenix
- .NET releases index: https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json ; https://github.com/dotnet/aspnetcore
- Gleam: https://github.com/gleam-lang/gleam

## 1. Laravel Go: verified

- "Today we are releasing the first beta of Laravel Go, a full-stack web framework for Go with routing, middleware, sessions, authentication, database models, queues, mail, workflows, and testing helpers built in." Published 2026-12-02 by Taylor Otwell. https://laravel.com/blog/introducing-laravel-for-go
- Built "directly on Go's standard `net/http` package and goroutines, with no third-party web framework underneath"; the app is an `http.Handler`. https://laravel.com/blog/introducing-laravel-for-go
- Laravel's own trade-off statement: compared with Laravel Rust it gives up "a bit of the 'magic' syntax, macros, and raw top-end speed (barely!)" for "super fast compile times, much less disk space usage, and straightforward, simple Go syntax that's great for agents and humans". https://laravel.com/blog/introducing-laravel-for-go
- Features in the post: typed validation structs (misspelled field names "fail to compile"); generic model query builders; migrations compiled into the binary; queues over database, Redis, SQS and Laravel Cloud; durable workflows on the queue workers; mail via Resend and SES; broadcasting with a bundled Go Reverb WebSocket server; Inertia with SSR; OpenTelemetry; social login for Google, GitHub and Microsoft; `go test` helpers with an in-memory app and controllable clock. https://laravel.com/blog/introducing-laravel-for-go
- **Strictness gap:** model column and relationship names are "checked against the model's fields when you build the query, panicking during tests" if mistyped. That is a runtime check, not a compile-time one (Laravel Rust checks these at compile time per the earlier note). https://laravel.com/blog/introducing-laravel-for-go
- **Other OIDC providers:** `social.UserInfo` reads standard OpenID Connect user-info endpoints (GitLab, Okta, Keycloak, Auth0). No SAML found. https://laravel.com/go/docs/social-login
- **Frontend types:** new apps ship React + TypeScript + Tailwind + Vite; example page props are typed by hand in TS (`type Post = { id: number; ... }`). No Go-to-TS generator found. https://laravel.com/go/docs/inertia
- **Multi-tenancy:** only hits for "tenant" are the Microsoft login `MICROSOFT_TENANT` setting. https://laravel.com/go/docs/social-login
- **Activity (2026-12-08):** https://github.com/laravel/go , https://github.com/laravel/go-framework

| Repo | Created | Releases | Commits since 2026-12-01 | Contributors | Stars | Open issues + PRs |
|---|---|---|---|---|---|---|
| laravel/go (skeleton) | 2026-11-10 | v0.1.0 (12-02) → v0.3.0 (12-08) | 20 | 8 | 1,887 | 16 |
| laravel/go-framework | 2026-11-10 | tags v0.1.0 → v0.3.0 | 292 | 26 | 660 | 110 |

The top committer on go-framework is `ampagent` (1,478 commits) ahead of `taylorotwell` (223): the framework is itself largely agent-written.

## 2. Rust options

### Laravel Rust activity (2026-12-08)

| Repo | Releases | Commits since 2026-12-01 | Contributors | Stars | Open issues + PRs |
|---|---|---|---|---|---|
| laravel/rust (skeleton) | v0.1.0 (11-29), v0.1.1, v0.1.2 (12-01), v0.1.3 (12-03), v0.2.0 (12-04), v0.3.0 (12-08) | 29 | 18 | 2,924 | 45 |
| laravel/rust-framework | tags up to v0.3.0 | 99 | 33 | 1,138 | 229 |

- Crate `laravel-rust` 0.3.0 published 2026-12-08, MIT, needs Rust 1.99; nine versions in ten days; 133,262 downloads. https://crates.io/api/v1/crates/laravel-rust
- Top committers on rust-framework: `ampagent` 1,822, `taylorotwell` 576. https://github.com/laravel/rust-framework
- Features, frontend, tenancy and SAML gaps: see the earlier note. Nothing found today changes them.

### Loco.rs

- "The one-person framework for Rust", Apache-2.0, 9,772 stars, created 2023-11; crate `loco-rs` 1.4.0 (2026-11-30); 25 commits since 2026-11-01. https://github.com/loco-rs/loco , https://crates.io/api/v1/crates/loco-rs
- Covers: SeaORM models and migrations, Axum controllers with validation, background jobs (Redis queue or in-process), scheduler, mailers on the job system, storage (disk, S3, GCP, Azure), cache. https://github.com/loco-rs/loco (README)
- Auth: built-in auth plus an OAuth sign-in how-to and `src/auth/oauth/` in the repo. No SAML found. https://github.com/loco-rs/loco
- **Multi-tenancy:** opt-in `multi-tenancy` feature since 1.2.0 (2026-09-24): mark the tenant column with `TenantEntity`, scope with `.in_tenant(id)`. "Scoping stays explicit, so a query without `.in_tenant` is unscoped." https://github.com/loco-rs/loco (`website/src/content/blog/loco-1-2-0.md`, `src/model/tenant.rs`) Analysis: forgetting `.in_tenant` leaks data across schools; PostgreSQL row-level security (backend note) is a safer floor in any stack.
- Frontend: `loco new` offers a separate `frontend/` app (README); no Inertia, no type generation found.
- Same Rust build cost as Laravel Rust (Axum, SeaORM, Tokio).

### Leptos and Dioxus (full-stack Rust UI)

- Leptos: MIT, 21,606 stars, latest `0.9.0-rc2` (2026-12-04). Dioxus: Apache-2.0, 40,067 stars, stable 0.7.11, `0.8.0-alpha.4` (2026-11-27). https://github.com/leptos-rs/leptos , https://github.com/DioxusLabs/dioxus , crates.io API
- Analysis: both replace React with Rust UI compiled to WebAssembly. That drops React, TanStack Router, Base UI and Zero, which the school-os frontend plan depends on, and both are pre-1.0. They are UI frameworks, not batteries (no queue, mail or tenancy). Not a fit.

### Axum + SeaORM / sqlx

- Axum 0.8.9 (MIT, 196.6M downloads in 90 days); SeaORM 2.0.4 (Apache-2.0); sqlx 0.9.1 (Apache-2.0, compile-time checked SQL, now at `transact-rs/sqlx`). https://crates.io/api/v1/crates/axum , https://crates.io/api/v1/crates/sea-orm , https://crates.io/api/v1/crates/sqlx , https://github.com/launchbadge/sqlx
- Analysis: a library kit, not a framework. Auth, queues, mail, tenancy and TS types are all assembly work. Loco and Laravel Rust are this kit pre-assembled.

## 3. Go options

| Option | Licence | Status (2026-12-08) | Covers | Missing for school-os |
|---|---|---|---|---|
| **Laravel Go** | MIT | Beta v0.3.0, 6 days old | Nearly everything (section 1) | SAML, tenancy, TS type generation; runtime (not compile) column checks |
| **Encore (Go and TS)** | MPL-2.0 | v1.58.12 (2026-12-08), 12,790 stars | Services, Postgres + migrations, Pub/Sub, cron, secrets; generates typed TS client (`encore gen client`); self-host via `encore build docker` | ORM, auth providers, mail, tenancy: bring your own. Its main value is cloud provisioning (AWS, GCP) |
| **Goravel** | MIT | v1.18.1 (2026-11-12), 534 stars, 48 contributors | Laravel-style: ORM, migrations, queue, mail, auth (JWT, session), authorization, scheduling, localization, testing | OAuth/OIDC, SAML, tenancy, realtime not in its module list; small community |
| **Buffalo** | MIT | Last release v1.1.4 (2026-03-20), previous 2025-10 | Rails-style full stack | Slow activity; not recommended for new work (analysis) |
| **PocketBase** | MIT | GitHub repo archived; moved to https://ganigeorgiev.com/pocketbase/pocketbase ; site shows v0.43.1; README warns it is "still under active development" | SQLite + realtime subscriptions, auth incl. OAuth2 (Google), files, admin UI | SQLite only, single app per instance, pre-1.0: wrong shape for many schools on PostgreSQL |
| **chi or echo + sqlc + River** | MIT / MIT / MIT / MPL-2.0 | chi v5.5.0 (2026-10-14), echo v5.4.7 (2026-11-20), sqlc v1.31.1 (2026-04-22), River v0.51.2 (2026-11-09) | Router, SQL-first typed queries, PostgreSQL job queue | Everything else is assembly: auth, mail, realtime, tenancy, TS types |

Sources: https://github.com/encoredev/encore , https://encore.dev/docs/go/cli/client-generation , https://github.com/goravel/framework , https://github.com/gobuffalo/buffalo , https://github.com/pocketbase/pocketbase , https://pocketbase.io/ , https://github.com/go-chi/chi , https://github.com/labstack/echo , https://github.com/sqlc-dev/sqlc , https://github.com/riverqueue/river (GitHub API, 2026-12-08).

Encore's README says the framework, compiler, runtime and CLI needed "to develop, build, and self-host" are open source; the managed platform is commercial. https://github.com/encoredev/encore

## 4. Others, briefly

- **ASP.NET Core:** MIT; .NET 10 is the current LTS (10.0.15, supported to 2028-11-14), .NET 11 STS released 2026-11-10. https://builds.dotnet.microsoft.com/dotnet/release-metadata/releases-index.json , https://github.com/dotnet/aspnetcore Analysis: very complete and strict (C# nullable references), but a second language again, and SAML and tenancy usually come from third-party packages (not checked).
- **Elixir Phoenix + Ash:** Phoenix v1.8.17 (MIT); Ash v3.40.0 (MIT, released 2026-12-07). Ash has built-in multitenancy with two strategies (`:attribute` filtering and per-schema `:context`). `ash_typescript` provides "Automatic TypeScript type generation for Ash resources and actions", and `inertia-phoenix` exists. https://github.com/phoenixframework/phoenix , https://github.com/ash-project/ash , https://hexdocs.pm/ash/multitenancy.html , https://github.com/ash-project/ash_typescript , https://github.com/inertiajs/inertia-phoenix Elixir's type checker is still inference-only: "User provided type signatures are planned for future releases." https://hexdocs.pm/elixir/gradual-set-theoretic-types.html
- **Gleam:** Apache-2.0, v1.19.2 (2026-10-12), statically typed on the BEAM. https://github.com/gleam-lang/gleam Analysis: no batteries-included web framework of Laravel's scope; small ecosystem; not relevant now.

## 5. Zero with a Go or Rust server

- "A copy of each mutator exists on both the client and on your server ... Often the implementations will be the same, and you can just share their code." https://zero.rocicorp.dev/docs/mutators
- Mutate endpoint in another language: "You can manually implement the mutate endpoint in any programming language. This will be documented in the future", pointing to the TS `handleMutateRequest` source as the reference. https://zero.rocicorp.dev/docs/mutators
- Query endpoint: "It is possible to implement the `ZERO_QUERY_URL` endpoint without using Zero's TypeScript libraries, or even in a different language entirely." https://zero.rocicorp.dev/docs/queries
- Zero is a TypeScript monorepo (`zero-cache`, `zero-client`, `zero-server`, `zql` packages); `@rocicorp/zero` 1.12.0, Apache-2.0. https://github.com/rocicorp/mono , https://registry.npmjs.org/@rocicorp/zero/latest
- Analysis: with Go or Rust, Zero still works, but (a) the client mutators stay TypeScript, so each write path is written twice in two languages, or (b) a TS mutate/query service sits beside the Go/Rust server, which brings back the TS server the switch was meant to remove. Inertia-style frameworks (Laravel Go/Rust) also assume server round-trips for page data, which overlaps with what Zero does.

## 6. Go vs Rust for this project

### Build time and disk

- Laravel's measurements (vendor): cold build on Laravel Cloud, median of 100 each: Laravel Go 1m 4s, Laravel Rust 3m 1s (slowest 6m 4s). Cold local build on an M4 Pro: Go 8.7s, Rust 19.4s. Incremental local build after adding one route: Rust 1.1s, Go 1.2s ("these timings will be longer in larger applications"). https://laravel.com/blog/laravel-rust-benchmark
- Rust's own survey: incremental rebuild wait was "by far the most common complaint"; "55% of respondents have to wait more than ten seconds for a rebuild"; about 45% of people who stopped using Rust cited long compile times as a reason; running rust-analyzer in a separate target directory to avoid lock contention costs "increased disk space usage". https://blog.rust-lang.org/2025/09/10/rust-compiler-performance-survey-2025-results/
- Laravel states Laravel Go uses "much less disk space" than Laravel Rust. https://laravel.com/blog/introducing-laravel-for-go (No measured `target/` size found; see Not verified.)

### Runtime

- Throughput in Laravel's ramp test, best 10-second window: Laravel Rust 1,774 req/s, Laravel Go 1,294, Rails 253, Django 183, Laravel PHP 97. https://laravel.com/blog/laravel-rust-benchmark No Node/TS framework was in the test.
- Go binaries are statically linked and include the runtime. https://go.dev/doc/faq
- Analysis: both give a small single-binary image. Rust has no garbage collector, so lower memory per request; Go's GC adds some RAM. For one school or a few hundred schools, either is far beyond the load; the bottleneck is PostgreSQL and the Chromebook client, not server CPU.

### Agent reliability evidence

- Multi-SWE-bench (1,632 issues across Java, TS, JS, Go, Rust, C, C++, 2025 models): "Go and Rust exhibit inconsistent performance across models, generally outperforming TS and JS but falling behind Java ... TS and JS consistently yield the lowest resolved rates". It also finds Go "demonstrates relatively low token consumption". https://arxiv.org/html/2504.02605v1
- SWE-bench Multilingual: Rust highest resolution rate, with the caveat that task difficulty differs by language (see the backend note).
- Analysis: these benchmarks measure fixing issues in existing open-source repos of very different difficulty, not building a new app with strict types and fast checks. They lean mildly toward Go/Rust over TS but do not isolate the language. The type-constrained-decoding evidence in the backend note (types catch most LLM compile errors) applies to TS, Go and Rust alike.

### Strictness

- Rust: "Rust does not have nulls", absence is `Option<T>`; errors are `Result` values the compiler makes you handle. https://doc.rust-lang.org/book/ch06-01-defining-an-enum.html
- Go: zero values include `nil` for pointers, functions, interfaces, slices, channels and maps, so nil dereference is possible at runtime; errors are ordinary return values that can be ignored without a linter. https://go.dev/ref/spec , https://go.dev/doc/faq
- TypeScript with `strict` has null safety but no checked errors; Zod validates at boundaries (analysis).
- Ranking (analysis): Rust > TS strict ≈ Go for compile-time guarantees; Go > TS > Rust for speed of the compile-feedback loop on a large codebase.

### Domain ecosystem (Go vs Rust; TS in the backend note)

| Need | Go | Rust |
|---|---|---|
| Google APIs (Classroom, Calendar, Drive) | Official `google.golang.org/api` with `classroom/v1`, `calendar/v3` (BSD-3, pushed 2026-12-08) https://github.com/googleapis/google-api-go-client | Official `google-cloud-rust` covers Google Cloud services only (README); Workspace APIs via community `google-apis-rs` (`google-calendar3` 7.0.0, `classroom1`) https://github.com/googleapis/google-cloud-rust , https://github.com/Byron/google-apis-rs |
| OIDC / OAuth | `coreos/go-oidc` (Apache-2.0, active), `markbates/goth` (MIT) | `openidconnect` 4.1.0 |
| SAML | `crewjam/saml` (BSD-2, pushed 2026-12-08), `gosaml2` (Apache-2.0) | `samael` 0.0.22, 109 stars |
| LTI 1.3 platform side | `meitner-se/go-lti` claims platform side but has 0 stars and was pushed this week; otherwise tool-side or proof-of-concept repos | `atomic-lti` 3.0.0, tool side (earlier note) |
| PDF | `maroto` (MIT, active); `go-pdf/fpdf` archived; Gotenberg (MIT) is an HTML-to-PDF service usable from any language | `printpdf` 0.13.1, `typst` 0.15.1 |
| iCal | `golang-ical` (Apache-2.0, active) | `icalendar` 0.17.17 |

Sources: GitHub API and crates.io API, 2026-12-08 (repos listed in Sources). Analysis: Go is ahead of Rust on Google APIs and SAML; both trail TypeScript on SAML-in-auth (Better Auth SSO) and neither has a mature LTI platform library (nor does TS).

### One language vs a faster compiled backend (analysis)

- One language keeps shared Zod schemas, oRPC end-to-end types, Drizzle types and Zero mutators in one codebase: an agent changes a field once and the compiler finds every use, front and back. With Go or Rust, Laravel's own docs show hand-written TS prop types, so a server field rename compiles fine and breaks in the browser.
- The speed win is real (roughly 10x PHP-class runtimes in Laravel's test) but school-os load is small; server CPU is not the constraint.
- Self-hosting: a Go or Rust single binary is simpler than Node, but school-os already plans one Docker image, which hides that difference.

## Verdict (analysis)

Top 3 whole-server options for school-os:

1. **The current TypeScript lean** (Hono, oRPC, Zod, Drizzle, PostgreSQL + RLS, pg-boss, Better Auth, Zero). One language end to end; Zero's mutators shared, not duplicated; OIDC and SAML per school via Better Auth's SSO plugin; widest domain library set. It is the only option where a type change is checked across server and browser in one pass.
2. **Laravel Go**, revisit at 1.0. The most complete compiled-language server: queues, durable workflows, mail, realtime, Inertia, Google login, fast builds, little disk. Held back by: 6-day-old beta, no SAML, no multi-tenancy, hand-written TS types, runtime (not compile-time) column checks, and Zero mutators written twice. Revisit when it reaches 1.0 and has tenancy and Go-to-TS type generation.
3. **Laravel Rust**, same shape with stronger compile-time checks but 2–3x slower builds and more disk, a pre-1.0 SAML crate and a thinner Google API story. (If realtime and built-in tenancy ever outweigh static typing, **Phoenix + Ash** would take this place: first-party multitenancy, TS type generation, Oban jobs; but Elixir typing is inference-only today.)

**Does Go or Rust change anything for us? No.** Neither removes TypeScript from school-os, both make Zero harder, neither has SAML or tenancy built in, and server speed is not the school's bottleneck. If a compiled server is ever needed, choose Go over Rust: faster builds on a disk-limited machine, official Google APIs, an active SAML library and lower agent token use, with only a small runtime gap in Laravel's own test.

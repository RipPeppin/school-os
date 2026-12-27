# TypeScript backend: Hono, oRPC, Drizzle, pg-boss and Better Auth

The server is TypeScript on Node.js: Hono for HTTP, oRPC procedures with Zod validation, Drizzle for the PostgreSQL schema and queries, pg-boss for background jobs, and Better Auth for sign-in. The same oRPC contract that the screens use (ADR 0002) is served by the real server, and it also publishes OpenAPI.

We built the same slice (sign-in, roster, saving a grade, one background job) in this stack, Effect 4, Laravel Go and Laravel Rust ([comparison](../research/2026-12-09-backend-slice-comparison.md)). All four worked. TypeScript keeps types from the database to the screen: a renamed column broke the route at compile time, and a renamed contract field broke the client. It was also the quickest for an agent to build and the cheapest on disk, and school-os stays one language.

Two follow-up tests changed the reasons, not the choice. A Laravel Go server kept to our contract when a contract test checked every response, and the TypeScript build caught none of its mistakes; so shared types save about 75 hand-copied lines per feature, but they are not what keeps a server honest. One Node process can serve many school databases for about 1–2 MB per extra school, so the memory gap (about 125–250 MB against about 20 MB for Go and Rust) matters only with one server per school.

Every procedure therefore has a contract test that parses its full response, because the oRPC client does not check responses. That test is also what lets a server in another language replace this one later.

We accept higher memory per server and no single-binary build. Effect 4 is not used because its HTTP API and SQL modules are still marked unstable. Laravel Rust is the compiled option to revisit on 2027-06-01, or sooner if it reaches 1.0, generates OpenAPI or TypeScript types, supports many schools per server, or builds with much less than 3.7 GB of output. Laravel Go is the fallback compiled option on the same terms.

We tried ArkType in place of Zod on 2026-12-26 and went back the same day: checking data was already a small part of the server's work, the first web build went from 3 to 19 seconds, and five open pull requests came into conflict. The [trial's report](../research/2026-12-26-arktype-trial.md) has the numbers, and the branch `archive/arktype` keeps the code.

# TypeScript backend: Hono, oRPC, Drizzle, pg-boss and Better Auth

The server is TypeScript on Node.js: Hono for HTTP, oRPC procedures with Zod validation, Drizzle for the PostgreSQL schema and queries, pg-boss for background jobs, and Better Auth for sign-in. The same oRPC contract that the screens use (ADR 0002) is served by the real server, and it also publishes OpenAPI.

We built the same slice (sign-in, roster, saving a grade, one background job) in this stack, Effect 4, Laravel Go and Laravel Rust ([comparison](../research/2026-12-09-backend-slice-comparison.md)). All four worked. TypeScript was the only one that keeps types from the database to the screen: a renamed column broke the route at compile time, and a renamed contract field broke the client. It was also the quickest for an agent to build and the cheapest on disk, and school-os stays one language.

We accept higher server memory (about 220 MB, against about 20 MB for the Go and Rust servers) and no single-binary build. Effect 4 is not used because its HTTP API and SQL modules are still marked unstable. Laravel Go is the compiled option to revisit once it reaches 1.0 and can generate OpenAPI or TypeScript types; Laravel Rust costs slow builds and gigabytes of build output.

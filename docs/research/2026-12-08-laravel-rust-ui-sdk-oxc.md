# Laravel Rust, ui-sdk and oxc for school-os

Checked 2026-12-08. Question (GitHub issue Today20092/school-os#3): are Laravel Rust, Vercel's ui-sdk and oxc (oxlint, oxfmt) worth adopting for school-os, against the current TypeScript lean (React + Vite + TanStack Router + Base UI + Tailwind; Hono + oRPC + Zod + Drizzle + PostgreSQL + pg-boss + Better Auth)?

Builds on [2026-12-08-school-platform-backend-stack.md](2026-12-08-school-platform-backend-stack.md) and [2026-12-08-school-platform-frontend-stack.md](2026-12-08-school-platform-frontend-stack.md). Facts there are linked, not repeated.

## Not verified

- **Laravel Rust compile times and disk use.** No first-party figure found. Nothing was built (the owner's C: drive is short on space). The size notes below come from crate metadata, not a measured `target/` folder.
- **Laravel Rust "18x faster than Laravel PHP".** Laravel's own benchmark claim; I did not read the benchmark post or reproduce it.
- **Laravel Rust multi-tenancy.** I searched the docs pages I fetched (index/installation, authentication, social login, queues, Inertia, packages, deployment) and found no tenancy feature. Other doc pages were not read, so absence is likely but not proven.
- **Rust crates for LTI 1.3 platform side, SAML, PDF, iCal.** Only crates.io metadata checked (version, downloads), not code quality or completeness.
- **ui-sdk accessibility in practice.** Only the project's own claims and docs were read; no screen-reader test was run.
- **ui-sdk and Base UI in one app.** No first-party statement either way. The coexistence points below are analysis from package metadata.
- **ui-sdk "more than twice as fast, at less than half the cost" agent claim.** Vendor claim; the `benchmarks/` folder in the repo was not read.
- **oxlint rule-by-rule parity with our future ESLint config.** Not run against code; school-os has little code yet.
- **oxfmt "about 99% of files match Prettier".** Project's own conformance claim; the snapshot file was not checked.

## Answer

1. **Laravel Rust: no for now; revisit 2027-06-01.** It is MIT, well built and agent-minded, and its frontend is Inertia + React + TypeScript, so school-os would use **two languages** (Rust back end, TypeScript front end). It is a 0.x beta released a week ago, has no built-in multi-tenancy, no SAML, and Rust's domain ecosystem (LTI platform side, SAML) is thin. It also brings heavy Rust builds on a machine short of disk. The TypeScript lean keeps one language and a larger, older ecosystem for this domain.
2. **ui-sdk: no for now; revisit when it reaches 1.0.** Apache-2.0, 55 unstyled React components built on framework-free "behaviors", WAI-ARIA patterns, RTL handled. But it is `0.1.0-beta.24`, six weeks old on npm, and overlaps Base UI almost one for one. Keep Base UI (MIT, 1.9.0, used by the school's sites). It could later sit beside Base UI for one widget Base UI lacks (for example a tree or a colour picker), but two popup and focus systems in one app is a cost to avoid by default.
3. **oxc: yes for oxlint now; oxfmt yes with eyes open.** oxlint is stable (1.97.0), MIT, 889 rules including typescript, react, jsx-a11y, import, unicorn and vitest, and type-aware linting is stable (60 of 62 typescript-eslint type-aware rules). It can replace ESLint + typescript-eslint for a single-package TS project. oxfmt is still beta (0.82.0) but claims ~99% Prettier-identical output and is used by large projects; adopt it instead of Prettier, and pin the version. One package pair (oxlint + oxfmt, or Vite+'s `vp check`, which wraps both) replaces ESLint + Prettier or Biome.

## Sources

- Laravel Rust announcement (Taylor Otwell, 2026-12-01): https://laravel.com/blog/introducing-laravel-for-rust
- Laravel Rust docs: https://laravel.com/rust/docs ; installation https://laravel.com/rust/docs/installation ; Inertia https://laravel.com/rust/docs/inertia ; social login https://laravel.com/rust/docs/social-login ; packages https://laravel.com/rust/docs/packages ; queues https://laravel.com/rust/docs/queues ; deployment https://laravel.com/rust/docs/deployment
- Laravel Rust skeleton repo: https://github.com/laravel/rust ; framework repo: https://github.com/laravel/rust-framework
- crates.io `laravel-rust`: https://crates.io/crates/laravel-rust (API https://crates.io/api/v1/crates/laravel-rust)
- crates.io: https://crates.io/crates/samael , https://crates.io/crates/openidconnect , https://crates.io/crates/icalendar , https://crates.io/crates/printpdf , https://crates.io/crates/typst , https://crates.io/crates/atomic-lti
- ui-sdk site: https://ui-sdk.dev/ ; llms index https://ui-sdk.dev/llms.txt ; core https://ui-sdk.dev/docs/core/llms.txt ; React https://ui-sdk.dev/docs/react/llms.txt ; agents https://ui-sdk.dev/docs/agents/llms.txt
- ui-sdk repo: https://github.com/vercel-labs/ui ; accessibility statement https://github.com/vercel-labs/ui/blob/main/ACCESSIBILITY.md
- npm registry: https://registry.npmjs.org/@ui-sdk/react , https://registry.npmjs.org/@ui-sdk/core , https://registry.npmjs.org/@base-ui/react , https://registry.npmjs.org/oxlint , https://registry.npmjs.org/oxfmt , https://registry.npmjs.org/oxlint-tsgolint , https://registry.npmjs.org/eslint , https://registry.npmjs.org/prettier , https://registry.npmjs.org/@biomejs/biome , https://registry.npmjs.org/typescript-eslint ; downloads https://api.npmjs.org/downloads/point/last-week/
- Base UI Direction Provider: https://base-ui.com/react/utils/direction-provider
- oxc repo and releases: https://github.com/oxc-project/oxc , https://github.com/oxc-project/oxc/releases
- Oxlint docs: https://oxc.rs/docs/guide/usage/linter ; rules https://oxc.rs/docs/guide/usage/linter/rules ; type-aware https://oxc.rs/docs/guide/usage/linter/type-aware ; JS plugins https://oxc.rs/docs/guide/usage/linter/js-plugins
- Oxfmt docs: https://oxc.rs/docs/guide/usage/formatter ; migrate from Prettier https://oxc.rs/docs/guide/usage/formatter/migrate-from-prettier
- Oxc blog sources (https://github.com/oxc-project/oxc-project.github.io/tree/main/src/blog): Oxlint stable https://oxc.rs/blog/2025-06-10-oxlint-stable ; Oxfmt beta https://oxc.rs/blog/2026-02-24-oxfmt-beta ; type-aware stable https://oxc.rs/blog/2026-07-22-type-aware-linting-stable ; tsrs https://oxc.rs/blog/2026-11-17-faster-type-aware-linting-with-tsrs

## 1. Laravel Rust

### What it is

- First beta released 2026-12-01: "routing, middleware, sessions, authentication, database models, queues, mail, workflows, and testing helpers", described as "Laravel reimagined in idiomatic Rust", "near feature parity to Laravel PHP". https://laravel.com/blog/introducing-laravel-for-rust
- Built on Axum and Tokio, async throughout. https://laravel.com/blog/introducing-laravel-for-rust
- Compile-time checks on column names, relationships, validated inputs, authorization and secrets; every input struct must declare who may submit it "or the code will not compile". https://laravel.com/blog/introducing-laravel-for-rust
- Databases: PostgreSQL, MySQL, MariaDB, SQLite; migrations compile into the binary. https://laravel.com/blog/introducing-laravel-for-rust
- Also: durable workflows on the queue workers, mail (Resend, SES), broadcasting with a bundled Rust Reverb WebSocket server, OpenTelemetry tracing, feature flags. https://laravel.com/blog/introducing-laravel-for-rust

### Maturity and licence

- Crate `laravel-rust` latest 0.2.0 (2026-12-04), first published 2026-11-29, MIT per version metadata, needs Rust 1.99. https://crates.io/api/v1/crates/laravel-rust
- Skeleton repo `laravel/rust` and framework repo `laravel/rust-framework`, both MIT; skeleton releases v0.1.2 (2026-12-01) to v0.2.0 (2026-12-04). https://github.com/laravel/rust , https://github.com/laravel/rust-framework
- The blog calls it beta and says remaining gaps "will be closed within the coming weeks". https://laravel.com/blog/introducing-laravel-for-rust

### Frontend: two languages

- Inertia for React, Vue and Svelte, with SSR. https://laravel.com/blog/introducing-laravel-for-rust
- "New Laravel applications come pre-configured with React, TypeScript, Tailwind, and Vite Plus." https://laravel.com/rust/docs/inertia
- Setup needs Rust, Node.js and Git. https://laravel.com/rust/docs/installation
- The skeleton's `package.json` runs `vp dev`/`vp build`/`vp check` (Vite+), React 19, `@inertiajs/react` 3.8, TypeScript. https://github.com/laravel/rust (`package.json`)
- So a Laravel Rust school-os is Rust on the server and TypeScript/React in the browser. In the Inertia examples, page prop types are written by hand in TypeScript (`type User = { id: number; name: string }`); I found no generator from Rust structs to TS types. https://laravel.com/rust/docs/inertia (analysis: the oRPC lean shares types end to end without that gap).

### Multi-tenancy, queues, auth, modules

- **Multi-tenancy:** none found (see Not verified). The only "tenant" hits are a queue-context example ("such as the active tenant") and Microsoft's `MICROSOFT_TENANT` login setting. https://laravel.com/rust/docs/queues , https://laravel.com/rust/docs/social-login
- **Queues:** one API over database, Redis, SQS and Laravel Cloud drivers, with retries, middleware, chains, batches. https://laravel.com/blog/introducing-laravel-for-rust
- **Google login:** built in for Google, GitHub and Microsoft; other OAuth 2.0 / OIDC providers (Okta, Keycloak, Auth0) can be added by implementing a provider. https://laravel.com/rust/docs/social-login
- **SAML:** not in the docs I read. The Rust SAML crate `samael` is still at 0.0.22. https://crates.io/crates/samael
- **Packages:** Laravel packages are ordinary Rust library crates that depend on `laravel-rust` and register a service provider adding config, services, routes, views, assets and migrations. https://laravel.com/rust/docs/packages This fits a modular design.

### Build size and disk

- `laravel-rust` 0.2.0 has 89 dependencies, including `aws-sdk-s3`, `aws-sdk-sqs`, `sqlx`, `opentelemetry` and `minijinja`, plus ~20 `laravel-rust-*` sub-crates. https://crates.io/api/v1/crates/laravel-rust/0.2.0/dependencies
- The skeleton sets `debug = "line-tables-only"` and turns off debug info for dependencies "making builds faster and binaries smaller". https://github.com/laravel/rust (`Cargo.toml`)
- Dev mode reruns `cargo run` on each change (nodemon) for both the server and the queue worker. https://github.com/laravel/rust (`package.json`)
- Analysis: a Rust web stack of this size typically needs several GB of `target/` and minutes for a clean build; not measured here.

### Agent-friendliness

- Laravel says it is built for a world where "humans will increasingly neither write nor manually read application code", and every new app ships agent skills. https://laravel.com/blog/introducing-laravel-for-rust
- The skeleton ships `AGENTS.md`, `CLAUDE.md` and eight skills (auth, database, Inertia frontend, queues and workflows, testing, upgrading, validation, writing apps). https://github.com/laravel/rust (`.agents/skills`)

### Domain ecosystem (Rust side)

- OIDC: `openidconnect` 4.1.0, actively updated. https://crates.io/crates/openidconnect
- iCal: `icalendar` 0.17.17. https://crates.io/crates/icalendar
- PDF: `printpdf` 0.13.1; `typst` 0.15.1 as a typesetting engine. https://crates.io/crates/printpdf , https://crates.io/crates/typst
- LTI 1.3: the crates found (`atomic-lti`, `atomic-lti-tool`) are named and described as tool-side; school-os needs the platform side. https://crates.io/crates/atomic-lti
- SAML: `samael` 0.0.22 (pre-1.0). https://crates.io/crates/samael

### Verdict (analysis)

No for now; revisit 2027-06-01 (after 1.0 or six months of releases). It does not remove TypeScript, it adds Rust. It lacks tenancy and SAML, and builds are heavy. Worth keeping an eye on: its compile-time authorization on inputs and its durable workflows are ideas school-os can copy in TypeScript (oRPC middleware that requires a policy per procedure; pg-boss for workflows).

## 2. ui-sdk (Vercel)

### What it is

- "A library of behaviors for agents to build and drive the next generation of user interfaces." Behaviors include `createPopup`, `createSelection`, `createTypeahead`, `createRovingFocus`, `createReorder`, `createResize`, `createViewport`, `createVirtualizer`; "50+ behaviors". https://ui-sdk.dev/
- A framework-free TypeScript core rendered in React, Vue, Svelte, Solid, web components and Angular. https://ui-sdk.dev/llms.txt
- 55 React components, including Dialog, Alert Dialog, Select, Combobox, Autocomplete, Menu, Popover, Tabs, Toast, Tooltip, Date Picker, Calendar, Tree, Command, Field, Number Input, OTP Input, Color Picker. https://ui-sdk.dev/docs/react/llms.txt
- Unstyled; optional default CSS (`@ui-sdk/core/web.css`) and a Tailwind cascade layer. https://ui-sdk.dev/docs/react/llms.txt
- Agent features: a skill, and agents that "read the page and work the controls directly" via an agent bridge and WebMCP. https://ui-sdk.dev/ , https://ui-sdk.dev/docs/agents/llms.txt

### Packages, licence, maturity

- npm `@ui-sdk/react` and `@ui-sdk/core`, latest `0.1.0-beta.24`, first published 2026-11-12, Apache-2.0; React peer `>=19`. https://registry.npmjs.org/@ui-sdk/react
- `@ui-sdk/react` had 1,572,093 downloads in the week 2026-12-01 to 12-07. https://api.npmjs.org/downloads/point/last-week/@ui-sdk/react
- Repo `vercel-labs/ui`, Apache-2.0, created 2026-10-26, packages for angular, core, react, solid, svelte, vue, web; all releases are prereleases. https://github.com/vercel-labs/ui

### Accessibility and RTL

- "Components follow the WAI-ARIA Authoring Practices pattern where there is one, work right to left and render the same attributes on the server"; `@ui-sdk/core/testing` checks roles, names, states and keys. https://github.com/vercel-labs/ui/blob/main/ACCESSIBILITY.md
- RTL: `createRovingFocus` handles right-to-left layouts; horizontal controls flip Left/Right under `{ dir: "rtl" }`; `isRTL` reads an element's computed direction. https://ui-sdk.dev/docs/core/llms.txt (Arabic is a stated need for the school; see the frontend note.)

### Compared with Base UI

| | ui-sdk | Base UI |
|---|---|---|
| Version | 0.1.0-beta.24 ([npm](https://registry.npmjs.org/@ui-sdk/react)) | 1.9.0 ([npm](https://registry.npmjs.org/@base-ui/react)) |
| Licence | Apache-2.0 | MIT |
| Weekly downloads (2026-12-01..07) | 1.57M ([npm](https://api.npmjs.org/downloads/point/last-week/@ui-sdk/react)) | 34.2M ([npm](https://api.npmjs.org/downloads/point/last-week/@base-ui/react)) |
| Frameworks | 6 ([llms.txt](https://ui-sdk.dev/llms.txt)) | React |
| RTL | follows computed `dir` ([core](https://ui-sdk.dev/docs/core/llms.txt)) | `DirectionProvider` plus your own `dir` ([docs](https://base-ui.com/react/utils/direction-provider)) |
| Used by the school's sites | no | yes (frontend note) |

Beside Base UI (analysis): both are unstyled npm packages with no shared runtime, so they install side by side. The costs are two sets of popup, focus-trap and layering logic (nested dialogs or a ui-sdk popover inside a Base UI dialog may fight over focus and outside-click), two styling-hook conventions, and agents needing two skills.

### Verdict (analysis)

No for now; revisit at its 1.0. Keep Base UI. If a widget Base UI lacks is needed (tree, colour picker, image cropper), consider one ui-sdk component in isolation then, and test focus with Base UI dialogs first.

## 3. oxc (oxlint, oxfmt)

### Status

- Repo MIT; weekly releases; latest `oxlint_v1.97.0` and `oxfmt_v0.82.0` (2026-12-07). https://github.com/oxc-project/oxc/releases
- Oxlint went stable in June 2025. https://oxc.rs/blog/2025-06-10-oxlint-stable
- Oxfmt reached beta on 2026-02-24; no stable post since, and it is still 0.x. https://oxc.rs/blog/2026-02-24-oxfmt-beta , https://registry.npmjs.org/oxfmt
- Downloads, week 2026-12-01..07: oxlint 58.8M, oxfmt 36.3M, ESLint 225M, Prettier 207M, Biome 31.7M. https://api.npmjs.org/downloads/point/last-week/

### Lint coverage

- 889 rules; plugins include eslint, typescript, react, react_perf, jsx_a11y, import, unicorn, promise, node, jsdoc, vitest, jest, vue, nextjs. https://oxc.rs/docs/guide/usage/linter/rules
- Type-aware linting is stable since 2026-07-22 (tsgolint v7, on TypeScript 7). https://oxc.rs/blog/2026-07-22-type-aware-linting-stable
- It now supports "60 of the 62" typescript-eslint type-aware rules; `--type-check` also reports TypeScript compiler errors from the same program. https://oxc.rs/docs/guide/usage/linter/type-aware , https://oxc.rs/blog/2026-07-22-type-aware-linting-stable
- New `tsrs` backend (Rust port of TypeScript): up to 5x faster than tsgolint, up to 98x faster than typescript-eslint. https://oxc.rs/blog/2026-11-17-faster-type-aware-linting-with-tsrs
- ESLint JS plugins run in Oxlint, but that feature is **alpha**; conformance-tested plugins include `eslint-plugin-react-hooks` and `eslint-plugin-playwright`. https://oxc.rs/docs/guide/usage/linter/js-plugins

### Formatting

- Oxfmt "uses Prettier's output as its baseline"; on its conformance suite "about 99% of files match Prettier's output exactly". https://oxc.rs/docs/guide/usage/formatter
- About 30x faster than Prettier and 2x faster than Biome (project benchmark). https://oxc.rs/docs/guide/usage/formatter
- Differences: default `printWidth` 100; one-command migration `oxfmt --migrate=prettier`; "Stay on Prettier if exact plugin behavior is still required". https://oxc.rs/docs/guide/usage/formatter/migrate-from-prettier
- Built in: import sorting and Tailwind class sorting. https://oxc.rs/blog/2026-02-24-oxfmt-beta
- Used by vuejs/core, vercel/turborepo, getsentry/sentry-javascript and others. https://oxc.rs/blog/2026-02-24-oxfmt-beta

### Can it replace ESLint + Prettier or Biome?

- Yes for a single-package TS + React project (analysis). Oxlint covers core, TS (including type-aware), React, hooks and jsx-a11y natively; oxfmt covers formatting. Vite+ (`vp check`) bundles both, and the Oxfmt docs point to Vite+ "for an integrated workflow". https://oxc.rs/docs/guide/usage/formatter/migrate-from-prettier
- Against Biome: Oxlint uses the real TypeScript checker for type-aware rules, while Biome uses its own type inference (as stated by Oxc). https://oxc.rs/docs/guide/usage/linter
- Gaps: a niche ESLint plugin (for example a TanStack or Drizzle plugin) runs only through alpha JS plugins; oxfmt is beta, so pin it.

### Verdict (analysis)

Yes. Use oxlint (with `--type-aware --type-check`) and oxfmt from the start, pinned, with config in the repo. Skip ESLint, Prettier and Biome. Revisit only if a needed ESLint plugin fails under JS plugins.

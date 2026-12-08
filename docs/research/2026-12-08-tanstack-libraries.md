# Which TanStack libraries should school-os use?

Checked 2026-12-08. Question (school-os issue #7, frontend stack): TanStack now lists about 20 libraries. Which ones should school-os use now, later or never? Two follow-ups: does TanStack DB tie us to a backend, and what is Oracles and is it ready? Also: would Astro help?

Builds on [TanStack Start as the server](2026-12-08-tanstack-start-as-server.md) and [Frontend and mobile options](2026-12-08-frontend-and-mobile-options.md); doesn't repeat them. Decisions taken from this note are in [ADR 0001](../adr/0001-frontend-stack.md).

## Answer

- **Use now:** Router, Query, Table, Virtual, Form, Charts (the owner chose Charts over shadcn's Recharts-based `Chart`), and Devtools while developing.
- **Use when the feature arrives:** Hotkeys (gradebook keyboard use) and Pacer (autosave, pacing resends). Both are beta.
- **Plan for, adopt at 1.0:** DB. It is built on Query and works with any API, so it doesn't tie us to a backend. Its offline transactions and SQLite persistence match the version 1 offline needs in [Zero sync engine risks](2026-12-08-zero-sync-engine-risks.md).
- **Watch:** Start (only for server-rendered public pages), Redact (a smaller React runtime that could help cheap Chromebooks start faster), Intent (agent skills shipped inside npm packages; fits per-module packages), Oracles (agent-built behaviour checks; fits #16).
- **Skip:** Store, AI, Markdown, Highlight, Config, CLI.
- **Astro:** not for the app, which is logged-in and interactive throughout. Starlight is a candidate for the help site (#29).

## Not verified

- Accessibility of TanStack Charts.
- Redact's version and how mature it is.
- TanStack DB offline transactions and SQLite persistence: read in the overview only, not tried.
- Version numbers for Table, Form, Virtual and Charts beyond the "stable" and "1.0" labels on tanstack.com.
- Astro and Starlight docs were not read; the Astro answer is analysis.

## The libraries

Status is the label on tanstack.com/libraries on 2026-12-08. No label means stable.

| Library | Status | What it is (TanStack's own description) | For school-os |
|---|---|---|---|
| Start | stable | Full-stack framework powered by TanStack Router | Watch. Only for server-rendered public pages. |
| Router | stable | Type-safe routing for React and Solid | Use. Typed URLs; each page's code loads only when opened. |
| Redact | none shown | "An alternative runtime for the React you love": a smaller, synchronous runtime that keeps your components and hooks | Watch. Test against the cheap-Chromebook startup measurement. |
| Query | stable | Asynchronous state management and data fetching | Use. Caching, retries, a cache kept on the device. oRPC connects to it. |
| DB | RC | "The reactive client-first store for your API" | Adopt at 1.0 (see below). |
| AI | fresh | AI building blocks for TypeScript | Skip until AI features and their privacy rules are decided. |
| Store | alpha | Framework-agnostic data store | Skip. Query and React state cover it. |
| Table | fresh | Headless, type-safe table and data-grid infrastructure | Use. Gradebook, rosters, attendance. |
| Charts | 1.0, stable API | A typed, tree-shakable chart grammar for SVG and Canvas; a basic React line chart is 32.1 kB gzip | Use. Owner's choice. |
| Form | stable | Headless, type-safe forms | Use, with shadcn `Field` components. |
| Markdown | none shown | A serializable document model for docs and AI streams | Skip. |
| Highlight | none shown | Syntax highlighting | Skip. |
| Virtual | stable | Virtualizing large lists | Use for long lists and big gradebooks. |
| Pacer | beta | Debouncing, throttling, rate limiting, queuing, batching | Later, optional. |
| Hotkeys | beta | Type-safe keyboard shortcuts with scopes and user rebinding | Later, for the gradebook. |
| Intent | alpha | Ship agent skills with npm packages | Watch. |
| Oracles | alpha | "Find bugs. Preserve the behavior you intended." | Watch; try on real code (see below). |
| Devtools | alpha | Devtools panel for TanStack libraries | Use while developing; never shipped to users. |
| Config | none shown | Tools for publishing JavaScript packages | Skip. |
| CLI | alpha | Project scaffolding | Skip. |

## TanStack DB doesn't tie us to a backend

DB "extends TanStack Query with collections, live queries and optimistic mutations, working seamlessly with REST APIs, sync engines, or any data source." Data loads into normalized collections, so screens query locally instead of asking for one endpoint per view. Writes show at once and are sent in the background. Its guides cover offline transactions ("retain pending mutations and retry them later") and SQLite persistence ("retain Collection rows across restarts").

Because a collection can load through an ordinary Query call to our oRPC API, DB works with any server that answers the contract ([ADR 0002](../adr/0002-screens-talk-only-to-the-api-contract.md)). Router can preload collections, and Table and Charts take the plain rows a live query returns.

Plan: build each module's data hooks on Query now, then move module by module to DB once it reaches 1.0. Keeping data behind module hooks limits a breaking DB change to the hooks. Decide in #15.

## Intent

`@tanstack/intent` is "a CLI for shipping and consuming Agent Skills as package artifacts." A skill is a Markdown guide that teaches a coding agent to use a library correctly. Intent versions the guide with each release, ships it inside the npm package, and finds skills in a project's dependencies. For school-os, each module package could ship its own skill. Version 0.x (alpha).

## Oracles

**What it does:** you state how the code should behave, and a coding agent builds checks that test it over many generated inputs. It "combines property-based testing, model-based testing, fuzzing and mutation testing."

**A session:**

1. The agent writes **probes**: small scripts that call the real code with chosen inputs.
2. It reports **findings**: possible bugs, docs that disagree with code, untested behaviour.
3. It proposes **laws** ("for every …" sentences, each with where the promise is written), and the developer approves or rejects each.
4. It writes an **oracle file**: the laws in prose, then a simple **model** of the expected answer, a **driver** that runs the real code, and a **check** that compares them over generated **histories** with a fixed **seed**.
5. **Shrinking** cuts a failing history down to the smallest one.
6. **Calibration** plants a wrong answer to prove the check rejects it.
7. The **gap check** makes small changes to a copy of the code (**mutants**, such as `<` for `<=`) and lists each one no law notices.
8. Each bug goes into the oracle first, then gets fixed.

Example laws for school-os: a final grade is always between 0 and 100; dropping the lowest score never lowers the average; resending an attendance record never counts it twice.

**Maturity:**

- npm `@tanstack/oracles`: versions 0.0.0-stage, 0.0.0 and 0.0.1. 0.0.1 was published 2026-12-03.
- Repo created 2026-11-02, MIT licence, about 170 stars and about 105 commits on `main` on 2026-12-08.
- The roadmap lists "candidates for public discussion, not dated delivery commitments."
  - **Usable today:** the agent-led sessions and skills, the JavaScript/TypeScript framework, the gap check, lint integration.
  - **Top priority:** other languages.
  - **Research:** reusable parts; agents turning a spec into code; Lean and TLA+ proofs; shared tools to compare approaches.

**For school-os:** low risk, because it only runs with the tests and the laws stay readable if the tool goes away (its guide says the agent can port the checks into a normal unit-test suite). Try one session on the gradebook maths and the attendance resend queue once they exist, pinned to one version. If it helps, add it to #16.

## Sources

- TanStack library list and descriptions: https://tanstack.com/libraries
- TanStack Charts: https://tanstack.com/charts/latest
- TanStack Redact: https://tanstack.com/redact/latest
- TanStack DB overview: https://tanstack.com/db/latest/docs/overview
- TanStack Intent overview: https://tanstack.com/intent/latest/docs/overview
- Oracles README: https://github.com/TanStack/oracles/blob/main/README.md
- Oracles roadmap: https://github.com/TanStack/oracles/blob/main/packages/oracles/docs/project/roadmap.md
- Oracles explore skill (session steps and terms): https://github.com/TanStack/oracles/blob/main/packages/oracles/skills/oracles-explore/SKILL.md
- npm registry data: `npm view @tanstack/oracles versions time`
- GitHub repo data: `gh api repos/tanstack/oracles`

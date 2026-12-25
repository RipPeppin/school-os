# Decisions

Each record here is a decision we made, and the pull request that made it. Open decisions are issues on the [decision map](https://github.com/Today20092/school-os/issues/1). The [architecture diagram](../diagrams/architecture-decisions.html) shows how the decisions fit together.

| ADR | Decision | Pull request |
| --- | --- | --- |
| [0001](0001-frontend-stack.md) | React single-page app with TanStack, in one monorepo | [#62](https://github.com/Today20092/school-os/pull/62) |
| [0002](0002-screens-talk-only-to-the-api-contract.md) | Screens talk only to the API contract | [#62](https://github.com/Today20092/school-os/pull/62) |
| [0003](0003-no-zero-sync-engine-in-v1.md) | No sync engine in v1; work offline as much as possible | [#62](https://github.com/Today20092/school-os/pull/62) |
| [0004](0004-one-database-per-school.md) | One PostgreSQL database per school | [#63](https://github.com/Today20092/school-os/pull/63) |
| [0005](0005-small-core-everything-else-a-module.md) | Small core; everything else is a module | [#63](https://github.com/Today20092/school-os/pull/63) |
| [0006](0006-school-theming-with-semantic-oklch-tokens.md) | School theming with semantic OKLCH tokens | [#63](https://github.com/Today20092/school-os/pull/63) |
| [0007](0007-privacy-defaults.md) | Privacy defaults: FERPA-level, published retention, AI off | [#63](https://github.com/Today20092/school-os/pull/63) |
| [0008](0008-install-and-admin-command-line.md) | One Docker image and an admin command line | [#63](https://github.com/Today20092/school-os/pull/63) |
| [0009](0009-repo-layout-and-tooling.md) | pnpm workspace, modules in `modules/`, oxc tools | [#67](https://github.com/Today20092/school-os/pull/67) |
| [0010](0010-typescript-backend.md) | TypeScript server: Hono, oRPC, Drizzle, pg-boss, Better Auth | [#68](https://github.com/Today20092/school-os/pull/68) |
| [0011](0011-translations-with-i18next.md) | Translations with i18next, Arabic from the first screen | [#76](https://github.com/Today20092/school-os/pull/76) |
| [0012](0012-ui-sdk-instead-of-base-ui.md) | UI SDK instead of Base UI under shadcn | [#83](https://github.com/Today20092/school-os/pull/83) |
| [0013](0013-theme-seeds-for-schools-classes-and-people.md) | Theme seeds for schools, classes and people | [#98](https://github.com/Today20092/school-os/pull/98) |
| [0014](0014-communications.md) | Built-in staff conversations and shared records | [#666](https://github.com/Today20092/school-os/pull/666) |
| [0015](0015-one-interface-vocabulary.md) | One interface vocabulary: each cue means one thing on every screen | [#796](https://github.com/Today20092/school-os/pull/796) |

## Built on these decisions

| Pull request | What it built |
| --- | --- |
| [#139](https://github.com/Today20092/school-os/pull/139) | The server core (sign-in, permissions, files, jobs, audit log, notifications, admin command line), the pilot's daily work and the beta Docker install |
| [#113](https://github.com/Today20092/school-os/pull/113) | Each school chooses its interface languages |

Add a row when a pull request adds an ADR.

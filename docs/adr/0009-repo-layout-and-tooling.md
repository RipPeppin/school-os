# Repo layout and tooling: pnpm workspace, modules in `modules/`, oxc

The code is one pnpm workspace with three kinds of package: the apps in `apps/` (the web app in `apps/web`, later joined by the server in `apps/server` and the help site in `apps/help`), shared packages in `packages/` (`contract`, `fake-data`, `ui`), and one package per module in `modules/<name>`, named `@school-os/module-<name>`. A module holds its manifest, its data hooks and its pages; the app only wires routes to those pages. Packages import each other only through `package.json` `exports`, and oxlint `no-restricted-imports` blocks oRPC outside the contract, fake data and server, and API calls from module pages. One root `tsconfig.json` type-checks everything with `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. oxlint (type-aware) and oxfmt replace ESLint and Prettier, as the [guardrails research](../research/2026-12-08-code-quality-guardrails.md) recommends. `pnpm check` runs them with `tsc` and Vitest, and CI runs it on every pull request.

We chose plain pnpm scripts over Turborepo because the whole check runs in seconds and one root tsconfig needs no per-package build order. We put modules in their own top-level folder so the core/module split from [ADR 0005](0005-small-core-everything-else-a-module.md) is visible in the tree.

## Consequences

- TypeScript was first kept on 6.x, the version shadcn's Vite template uses. The repo has since moved to TypeScript 7 (the Go compiler, `typescript` ~7.0 in the root `package.json`), which `tsc` runs in `pnpm check`.
- Each new module adds its own folder; the lint overrides match `modules/*/src/pages/**`, so they need no edit.
- Scripts run with Node's built-in TypeScript support (`node scripts/x.ts`), so there is no `tsx` dependency.

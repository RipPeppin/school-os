# school-os: working rules

Status: planning, with a runnable skeleton: one teacher screen ("My classes" and a class roster) on generated fake data. No server yet. The plan is a decision map in this repo's GitHub issues: one issue labelled `wayfinder:map`, with one child issue per decision (labels `wayfinder:research`, `wayfinder:grilling`, `wayfinder:prototype`, `wayfinder:task`).

## Commands

Node 24+, pnpm 11. Run `pnpm check` before you say a change is done; CI runs the same command and `pnpm build`.

- `pnpm dev`: the app on port 5173, on all interfaces.
- `pnpm check`: oxfmt check, oxlint (type-aware), `tsc`, Vitest. `pnpm fix` formats and applies lint fixes.
- `pnpm build`, `pnpm openapi` (writes `packages/contract/openapi.json`, not committed).

## Layout

See [ADR 0009](docs/adr/0009-repo-layout-and-tooling.md).

- `apps/web`: the Vite app. Routes, the shell (theme, text direction, feedback button) and the choice of API client. No feature screens.
- `packages/contract`: the oRPC + Zod contract, record types, `ModuleManifest`, and `ApiProvider`/`useApi` (`@school-os/contract/react`).
- `packages/fake-data`: seeded generated data that implements the contract in-process, plus the contract test.
- `packages/ui`: shadcn components on Base UI and the theme tokens (`src/styles/globals.css`, the only file with raw colours).
- `modules/<name>`: one package per module, `@school-os/module-<name>`: `manifest.ts`, `hooks.ts` (the only file that calls the API), `pages/`.
- Import other packages only through their `exports`. Lint blocks oRPC outside the contract and fake data, and API access from module pages.
- `shadcn add` run in `packages/ui` currently writes files to the wrong folder in this repo. Run it with `--dry-run` first and move the files into `packages/ui/src/components` if needed.

- Read [What we care about](docs/principles.md) before you design or build anything people use. Check hard decisions against it.
- Decisions are recorded as ADRs in `docs/adr/` once made. Domain terms go in `GLOSSARY.md`.
- Never put real student, parent or staff data in this repo or on development machines. Use generated fake data.
- Research for school-os lives in `docs/research/`, one note per question, indexed in `docs/research/README.md` (question, finding, which ticket it fed). Add new notes there and add a row to the index. Notes about the pilot school itself (Florida privacy, its tools map) stay in that school's private repo.
- For version selection, release stages or release preparation, read [the versioning policy](docs/releasing.md).
- Don't commit or push unless the user asks. Sign off every commit with `git commit -s` (DCO, see [CONTRIBUTING.md](CONTRIBUTING.md)).

## Agent skills

### Issue tracker

Issues live in GitHub Issues for `Today20092/school-os` (use the `gh` CLI). See `docs/agents/issue-tracker.md`.

### Triage labels

The five default labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

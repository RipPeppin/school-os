# Which code-quality guardrails should school-os use?

Checked 2026-12-08. Question (school-os issue #16, code quality guardrails for agents): which checks should every change pass, and which tool should do each one? A **guardrail** is a check that runs without a person, fails on a mistake and says how to fix it, so an agent that breaks one corrects itself.

school-os has no application code yet, so nothing here was run against code. Each verdict rests on the plan ([ADRs 0001-0005](../adr/), [What we care about](../principles.md)) and on what each tool's own docs and repo say it does. Versions, licences and dates come from the GitHub API and repo docs on 2026-12-08. Use this note when the first scaffold PR is written, and when a ticket decides to adopt one of these tools.

## Answer

- **Already accepted by the owner (2026-12-08):** TypeScript strict, oxlint and oxfmt, a module-boundary rule, Vitest unit and contract tests, a few Playwright tests of the main flows, a fake-data seed script, all in CI and blocking merge; a TanStack Oracles trial later on the gradebook maths.
- **Put in the first scaffold PR:** module boundaries through workspace `exports` plus oxlint `no-restricted-imports` and `import/no-cycle`; stricter tsconfig flags and no silent suppressions; one `pnpm check` command. Turn on GitHub push protection the same day.
- **Adopt as features arrive:** contract tests over HTTP with oRPC `OpenAPILink` (any server language can pass them); Paraglide typed messages, `react/jsx-no-literals` and an en/ar key-parity test; shadcn `rtl` and Arabic Playwright runs; oxlint `jsx_a11y` plus axe in Playwright; dependency review with an AGPL-compatible licence allowlist, Dependabot and a release-age delay; Knip; Lefthook pre-commit and CODEOWNERS on check configs.
- **Trial later:** Schemathesis, eslint-plugin-better-tailwindcss logical-properties rule, Betterleaks with personal-data rules, Squawk on migrations.
- **Skip:** dependency-cruiser (unless pattern lists get unwieldy), Sheriff, eslint-plugin-boundaries, Gitleaks, TruffleHog, OSV-Scanner, Renovate, Stryker, jscpd, Vite+.
- **Raised as design questions, not tools:** Paraglide as the translation library (#25); a separate Postgres schema and role per module (#8).

## Not verified
- No code exists, so no check was run, timed or tested against a false-positive rate. Speed claims are upstream claims.

- Versions, licences and dates come from the GitHub API and repository docs on 2026-12-08.

- Not verified: Oxlint running eslint-plugin-better-tailwindcss; Paraglide's fallback when a translation is missing; the minimum pnpm version for `minimumReleaseAge`; `@faker-js/faker`'s current licence.

## Coverage map
| Layer | Status in the baseline | Evidence / what fills it |
|---|---|---|
| Format | covered | oxfmt, already judged "yes with eyes open" (research note on oxc; oxfmt is 0.x beta). One owner for TS/TSX/JSON/CSS. |
| Lint | covered | oxlint 1.97.0 (MIT, 2026-12-07) with typescript, react, jsx_a11y, import, vitest plugins. Needs a rule list (card 3). |
| Types | partly | "Strict" alone misses `noUncheckedIndexedAccess` and suppression rules. Card 3. |
| Data at trust boundaries | covered by design | ADR 0002: Zod schemas on the oRPC contract validate every request and response. Needs a rule that screens never bypass it (card 1). |
| Architecture (module seams) | gap: tool not chosen | ADR 0005: modules talk only through typed interfaces and events, never each other's tables. ADR 0002: only one adapter touches each framework. Card 1. |
| Behavior | partly | Vitest unit tests covered. Contract tests must also run against a non-TypeScript server (ADR 0002 names Laravel Go). Card 2. |
| Translations (en + ar) | gap | Not in the baseline. Frontend note leans to Paraglide JS. Card 4. |
| Right-to-left layout | gap | Not in the baseline. Physical classes such as `ml-4` break Arabic. Card 5. |
| Rendered product + accessibility | partly | Playwright planned; no accessibility engine. principles.md: "Anybody should be able to use it, whatever their age." Card 6. |
| Secrets and real data | gap | AGENTS.md and CONTRIBUTING.md forbid real people's data, but only in prose. Card 7. |
| Dependencies and licences | gap | Project is AGPL-3.0; no licence or update check planned. Card 8. |
| Dead code | gap | Agents leave unused exports and packages. Card 9. |
| Database migrations | gap (later) | ADR 0004: one database per school, so a bad migration runs on every school. Card 11. |
| Enforcement | partly | "In CI, blocking merge" is planned. Missing: one command, pre-commit, review of check configs. Card 10. |
| Duplication, mutation testing | not yet | No code to measure. Oracles trial already planned for gradebook maths. |

## Recommendations

### 1. Module boundaries with what we already have: package exports + oxlint import rules (adopt)

**Drift prevented:** ADR 0005 ("never through each other's tables"), ADR 0002 ("never by calling the transport directly"; "only one adapter each touches the web framework, the database…"). The baseline says "a module-boundary rule" but names no tool.

**Before / after:** Before: an agent writing the gradebook imports `modules/attendance/src/db/schema.ts` to read the attendance table, or calls `fetch` from a screen. Nothing stops it. After: the TypeScript build fails ("subpath not exported by package") and oxlint prints a custom message, e.g. "Import attendance through `@school-os/attendance/contract`; modules never read each other's tables."

**How:**
- Each module is a pnpm workspace package whose `package.json` `exports` lists only its public entry points (contract, events, hooks). TypeScript with `moduleResolution: "bundler"` refuses any other subpath. No extra tool.

- oxlint `no-restricted-imports` with `patterns` (regex and groups supported in oxlint's implementation) and per-folder `overrides`: modules may not import `@school-os/module-*` internals; screens may not import `@orpc/client` outside each module's data hooks; school logic may not import `hono`, `drizzle-orm`, `better-auth` or `pg-boss` outside the adapter folder. `no-restricted-globals` for `fetch` in screen code.

- `import/no-cycle` (native oxlint) for cycles.

**Benefit:** Zero violations on day one, so it never needs a baseline. Runs inside the lint pass agents already run. Works the same if the server moves to Go, because it only governs the TypeScript side; table ownership on the server is covered by the same exports rule for Drizzle schema files.

**Tradeoff:** Pattern rules are lists you keep up to date as modules are added. They cannot express rich graph rules ("only core may depend on X, and only through Y").

**Alternatives:** skip now dependency-cruiser 18.9.1 (MIT, released 2026-12-08): full graph rules and diagrams; a separate CI step. Trial it only when pattern lists get unwieldy. skip Sheriff 0.21.1 (MIT, now `sheriff-arch/sheriff`): tag-based, CLI works standalone, but its editor feedback is an ESLint plugin. skip eslint-plugin-boundaries 7.4.5 (MIT): would need oxlint JS plugins, which are alpha and not in the conformance-tested list.

**Next step:** In the first scaffold PR: one module package with `exports`, the rules in `.oxlintrc.json`, and a deliberate bad import in a throwaway commit to see it go red. Rollback: delete the rule block.

**Source / confidence:** oxlint rule source `crates/oxc_linter/src/rules/eslint/no_restricted_imports.rs` (patterns, group, regex), `import/no_cycle.rs`, [JS plugins: "currently in alpha"](https://oxc.rs/docs/guide/usage/linter/js-plugins). Documented capability; not run here.

### 2. Contract tests over HTTP, so any server language can pass them (adopt)

**Drift prevented:** ADR 0002: "any server that passes the contract tests replace another, including Laravel Go". Vitest tests that import the server's router in-process would only ever test a TypeScript server.

**Before / after:** Before: a contract test calls the TypeScript handler directly; a Go server could never be checked. After: the same Vitest suite talks HTTP to `CONTRACT_BASE_URL` through oRPC's `OpenAPILink`; it runs against the fake-data server and the real server, whatever language serves it.

**How:**
- Contract suite uses `createORPCClient(new OpenAPILink(contract, {url}))`. oRPC docs: OpenAPILink calls "OpenAPI Handler or any OpenAPI-compliant server through a typesafe oRPC client". Responses are checked against the contract's Zod output schemas.

- Generate `openapi.json` from the contract, commit it, and fail CI on `git diff --exit-code`. Any contract change then shows up as a reviewed diff.

- Tests seed the database with the fake-data seed script, so both servers see the same data.

**Benefit:** Keeps the backend decision (#6) open, as ADR 0002 intends. Agents get typed, named failures.

**Tradeoff:** HTTP tests are slower than in-process ones; keep unit tests for logic.

**Later:** trial Schemathesis 4.35.2 (MIT, 2026-12-07): generates inputs from the OpenAPI file to find crashes and schema mismatches. Pass condition: runs against the first real server in under 5 minutes with no false failures. Python, so it is a CI-only tool.

**Source / confidence:** [oRPC OpenAPILink docs](https://orpc.dev/docs/openapi/link) (repo `unnoq/orpc`, MIT); [Schemathesis repo](https://github.com/schemathesis/schemathesis). Documented; not run.

### 3. Stricter types and no silent suppressions (adopt)

**Drift prevented:** Gradebook maths and attendance lists index arrays and records; "strict" still types `grades[i]` as defined. Agents also reach for `any` and `@ts-ignore` when stuck.

**Before / after:** Before: `scores[0].value` compiles and crashes on an empty class. After: the compiler requires the empty case. `// @ts-ignore` fails lint; `// @ts-expect-error` needs a written reason.

**How:** tsconfig: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `verbatimModuleSyntax`. oxlint: `typescript/no-explicit-any`, `typescript/ban-ts-comment` (description required), type-aware `typescript/no-floating-promises` (unhandled saves matter for the offline queue in ADR 0003), `--report-unused-disable-directives`, `--deny-warnings` in CI.

**Benefit:** Cheap now; very expensive to turn on after agents write thousands of lines.

**Tradeoff:** `exactOptionalPropertyTypes` can clash with some library types; drop it if it does and record why.

**Source / confidence:** oxlint rule files `typescript/ban_ts_comment.rs`, `no_explicit_any.rs`, `no_floating_promises.rs`; type-aware linting stable since 2026-07-22 (repo research note). Documented.

### 4. Translation guardrails: typed messages, no hard-coded text, en/ar parity (adopt)

**Drift prevented:** English and Arabic from day one. Agents write English strings straight into JSX and forget the Arabic file. Arabic has six plural forms.

**Before / after:** Before: `<Button>Save</Button>` ships, Arabic users see English. After: oxlint flags the literal; a missing message is a type error; a test fails if `ar` lacks a key that `en` has.

**How:**
- Paraglide JS (MIT, repo now `generaltranslation/paraglide-js`; the frontend note's lean) compiles messages to typed functions, so `m.save_button()` that does not exist fails `tsc`. Plurals use `Intl.PluralRules` (docs, variants page).

- oxlint `react/jsx-no-literals` (native rule) in screen packages.

- A ~15-line Vitest test: same key set in `messages/en.json` and `messages/ar.json`, and every plural message renders for counts 0, 1, 2, 3, 11, 100 in `ar`.

**Tradeoff:** The i18n library is not decided yet (#7). If i18next wins instead, swap the type check for `i18next-cli` extraction (MIT); the lint rule and parity test stay.

**Source / confidence:** oxlint `react/jsx_no_literals.rs`; Paraglide `docs/variants.md`. Missing-translation fallback behaviour not verified, so the parity test is the guardrail.

### 5. Right-to-left: logical classes enforced, plus Arabic runs of the main flows (trial)

**Drift prevented:** Agents write `ml-4`, `left-0`, `text-left`, `rounded-l`. Each mirrors wrong in Arabic and nobody notices in English review.

**Before / after:** Before: a physical class passes every check. After: lint reports it and auto-fixes to `ms-4`, `inset-s-0`, `rounded-s`; the Playwright Arabic project shows the flow in `dir="rtl"`.

**How:**
- adopt `"rtl": true` in `packages/ui/components.json`: the shadcn CLI converts physical classes to logical ones when components are added (shadcn changelog, January 2026; `shadcn migrate rtl` for existing files).

- trial eslint-plugin-better-tailwindcss 4.12.0 (MIT, 2026-12-08), rule `enforce-logical-properties`, loaded through oxlint JS plugins. It describes itself as an "ESLint/Oxlint plugin". It respects `ltr:`/`rtl:` variants. Uncertainty: JS plugins are alpha and this plugin is not in Oxc's conformance list. Pass condition: on a sample of 20 shadcn components plus a seeded bad file, it reports every physical class, fixes correctly, and adds under 2 s to lint. Fallback: an ast-grep rule (MIT) on className strings.

- adopt A second Playwright project with `locale: "ar"` that runs the same main flows.

**Tradeoff:** The plugin also needs the Tailwind entry CSS path configured. Logical block classes (`pbs-*`) read unusual; limit the rule to the inline axis if they confuse people.

**Source / confidence:** [rule docs](https://github.com/schoero/eslint-plugin-better-tailwindcss/blob/main/docs/rules/enforce-logical-properties.md); [shadcn RTL docs](https://ui.shadcn.com/docs/rtl); Oxc JS plugins page. Documented; Oxlint compatibility unproven.

### 6. Accessibility: static rules plus axe in the Playwright tests (adopt)

**Drift prevented:** principles.md: young students, grandparents, people not comfortable with technology. Agents drop labels and build click-only `div`s.

**Before / after:** Before: an unlabeled icon button passes. After: oxlint `jsx_a11y` flags it at write time; axe fails the Playwright test on the rendered page, in English and Arabic.

**How:** oxlint `jsx_a11y` plugin (36 native rules). `@axe-core/playwright` 4.14.1 (MPL-2.0, 2026-11-24) called at the end of each main-flow test, failing on serious and critical results, with WCAG 2.2 AA tags.

**Tradeoff:** Automated checks find roughly a third of issues; keyboard and screen-reader checks stay manual. MPL-2.0 is fine as a dev dependency.

**Source / confidence:** [axe-core-npm repo](https://github.com/dequelabs/axe-core-npm); oxlint `rules/jsx_a11y/`. Documented.

### 7. Secrets and real data: push protection now, PII rules as a trial (adopt)

**Drift prevented:** AGENTS.md: "Never put real student, parent or staff data in this repo." Only prose enforces it. An agent may paste a real roster export as a fixture, or commit a `.env`.

**Before / after:** Before: a CSV with real names or a token merges. After: GitHub refuses the push for known secret formats; a scanner fails on SSN-like numbers, phone numbers and emails outside `example.org`/`.test`.

**How:**
- adopt GitHub secret scanning with push protection (repo settings, free on public repos). No code.

- adopt Seed convention in the seed script: fixed random seed, emails only at reserved domains (`example.org`, RFC 2606), so any other domain in test data is suspicious.

- trial Betterleaks 1.10.1 (MIT, by the Gitleaks authors, 2026-11-12) in pre-commit and CI with custom rules for SSNs, US phone numbers and non-reserved email domains in `fixtures/`, `seed/` and `*.csv`. Pass condition: catches a planted fake-but-realistic SSN, phone and `@gmail.com` address, and gives zero findings on the seed output.

**Alternatives:** skip Gitleaks 8.30.1: same authors moved to Betterleaks; last Gitleaks release 2026-03-21. skip TruffleHog: AGPL and heavier than needed.

**Source / confidence:** [Betterleaks README](https://github.com/betterleaks/betterleaks) ("maintained by the folks who made Gitleaks"); GitHub API release data. PII-rule false-positive rate unknown until tried.

### 8. Dependencies: update bot, licence allowlist, release-age delay (adopt)

**Drift prevented:** school-os is AGPL-3.0. Agents add packages freely; one with an incompatible or missing licence, a known vulnerability, or a hijacked release can slip in.

**Before / after:** Before: `pnpm add some-lib` merges unchecked. After: the PR check lists the new package's licence and fails if it is not on the allowlist or has a high-severity advisory.

**How:**
- `actions/dependency-review-action` 5.0.1 (MIT, 2026-11-17) with `allow-licenses` (MIT, ISC, BSD-2/3, Apache-2.0, MPL-2.0, 0BSD, CC0, AGPL/GPL/LGPL-3.0-compatible) and `fail-on-severity: high`.

- Dependabot version updates for npm and GitHub Actions, grouped weekly.

- pnpm `minimumReleaseAge` in `pnpm-workspace.yaml` (e.g. 3 days) so a just-hijacked release is not installed; `pnpm install --frozen-lockfile` in CI.

**Alternatives:** skip OSV-Scanner 2.7.1 (Apache-2.0; has `--licenses=` allowlists): overlaps dependency review on GitHub. Keep it as the fallback if CI leaves GitHub. skip Renovate: Dependabot is enough for one repo.

**Source / confidence:** [dependency-review-action](https://github.com/actions/dependency-review-action); [OSV licence scanning](https://github.com/google/osv-scanner/blob/main/docs/license-scanning.md); pnpm docs reference `minimumReleaseAge` (exact minimum pnpm version not re-checked).

### 9. Knip for unused files, exports and dependencies (adopt)

**Drift prevented:** Agents add a helper next to an existing one, or leave a package after a refactor. In a modular monorepo these pile up fast.

**Before / after:** Before: dead exports and unused packages stay. After: CI lists them by file.

**How:** Knip 6.54.0 (ISC, 2026-12-08), workspace mode, once the first two packages exist. Module public entry points listed as entries so exported contracts are not reported.

**Tradeoff:** Needs entry configuration; review before deleting.

**Source / confidence:** [knip.dev](https://knip.dev), GitHub API. Documented.

### 10. Enforcement: one command, pre-commit, protected check configs (adopt)

**Drift prevented:** A guardrail an agent can skip or weaken gives false confidence. An agent that cannot pass a rule may edit `.oxlintrc.json` instead.

**How:**
- `pnpm check` runs format check, lint, types, Knip and unit tests; AGENTS.md names it. `pnpm fix` is the separate write command.

- Lefthook 2.3.2 (MIT, 2026-12-07) pre-commit: oxfmt and oxlint on staged files only, plus Betterleaks if adopted.

- CODEOWNERS on `.oxlintrc.json`, `tsconfig*.json`, `.github/`, `lefthook.yml`, `pnpm-workspace.yaml`; required status checks in branch protection.

**Alternatives:** skip Vite+ 1.9.0 (MIT): `vp check` bundles oxlint, oxfmt and Vitest, but plain pnpm scripts already do this without another layer.

### 11. Squawk on database migrations (when the first migration exists) (trial)

**Drift prevented:** ADR 0004: migrations loop over every school's database. An agent adding a column with a default and a lock, or a non-concurrent index, can stall every school.

**How:** Squawk 2.75.0 (Apache-2.0, 2026-12-07) lints the generated SQL files, so it works whatever the server language is. Pass condition: flags a planted `CREATE INDEX` without `CONCURRENTLY` and passes Drizzle's normal output after a short ignore list.

**Source / confidence:** [Squawk repo](https://github.com/sbdchd/squawk). Not tried on Drizzle output.

### 12. Already decided or not yet useful (keep)

- keep oxlint + oxfmt, Vitest, Playwright, the seed script: the accepted baseline. Use `vitest run`, never watch mode, in scripts agents call.

- trial TanStack Oracles (alpha) on gradebook maths, as already planned.

- skip Stryker 10.1.1 mutation testing: Oracles already includes mutation; revisit only if it is dropped.

- skip jscpd duplication: no code; Knip and review cover the worst cases.

- skip Database-level module isolation (one Postgres schema and role per module): strong and language-neutral, but it is a design choice for #8, not a lint tool. Raise it there.

top
### Top recommendation

Put card 1 (package `exports` + oxlint `no-restricted-imports` for module internals, the transport and the framework adapters), card 3's tsconfig flags and card 10's `pnpm check` into the very first scaffold PR. They cost nothing while the code is empty, they enforce ADRs 0002 and 0005 directly, and they are the hardest to add later: once agents write code across seams, every rule needs a baseline of violations. Turn on GitHub push protection the same day; it is a settings switch.

## Sources

Tool repositories and docs, as checked by the review on 2026-12-08:

- oxlint and oxfmt: https://github.com/oxc-project/oxc ; JS plugins: https://oxc.rs/docs/guide/usage/linter/js-plugins
- oRPC OpenAPILink (contract tests over HTTP): https://orpc.dev/docs/openapi/link (repo https://github.com/unnoq/orpc)
- Schemathesis: https://github.com/schemathesis/schemathesis
- Paraglide JS: https://github.com/generaltranslation/paraglide-js (moved from the opral organisation, per the review)
- shadcn right-to-left: https://ui.shadcn.com/docs/rtl
- eslint-plugin-better-tailwindcss `enforce-logical-properties`: https://github.com/schoero/eslint-plugin-better-tailwindcss/blob/main/docs/rules/enforce-logical-properties.md
- axe for Playwright: https://github.com/dequelabs/axe-core-npm
- GitHub push protection: https://docs.github.com/en/code-security/secret-scanning/introduction/about-push-protection
- Betterleaks: https://github.com/betterleaks/betterleaks
- dependency-review-action: https://github.com/actions/dependency-review-action
- OSV-Scanner licence scanning: https://github.com/google/osv-scanner/blob/main/docs/license-scanning.md
- Knip: https://knip.dev
- Lefthook: https://github.com/evilmartians/lefthook
- Squawk: https://github.com/sbdchd/squawk
- Skipped, for reference: dependency-cruiser https://github.com/sverweij/dependency-cruiser ; Sheriff https://github.com/softarc-consulting/sheriff ; eslint-plugin-boundaries https://github.com/javierbrea/eslint-plugin-boundaries ; Gitleaks https://github.com/gitleaks/gitleaks ; TruffleHog https://github.com/trufflesecurity/trufflehog ; Renovate https://github.com/renovatebot/renovate ; Stryker https://github.com/stryker-mutator/stryker-js ; jscpd https://github.com/kucherenko/jscpd
- TanStack Oracles (planned trial): https://github.com/TanStack/oracles

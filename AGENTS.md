# school-os: working rules

Status: planning. No application code yet. The plan is a decision map in this repo's GitHub issues: one issue labelled `wayfinder:map`, with one child issue per decision (labels `wayfinder:research`, `wayfinder:grilling`, `wayfinder:prototype`, `wayfinder:task`). When the first code lands, add its setup, build, full-test and single-test commands here.

- Read [What we care about](docs/principles.md) before you design or build anything people use. Check hard decisions against it.
- Never put real student, parent or staff data in this repo or on development machines. Use generated fake data.
- Research for school-os lives in `docs/research/`, one note per question, indexed in `docs/research/README.md` (question, finding, which ticket it fed). Add new notes there and add a row to the index. Notes about the pilot school itself (Florida privacy, its tools map) stay in that school's private repo.
- For version selection, release stages or release preparation, read [the versioning policy](docs/releasing.md).
- Commit or push only when the user asks. Sign off every commit with `git commit -s` (DCO), write messages as `type: summary`, and keep each pull request to one change. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Where things are

- `docs/adr/`: decisions, one ADR each. `GLOSSARY.md`: domain terms.
- `docs/research/`: research notes and their index.
- `docs/features.md`, `docs/roadmap.md`, `docs/integrations.md`: what school-os will do, when, and what it connects to.
- `docs/diagrams/`, `docs/images/`: architecture diagrams and README images.
- `docs/agents/`: how agent skills use this repo's issue tracker, labels and domain docs.

## Keep the code easy to change

school-os must outlive its first contributors. When you write or review code:

- Keep to the seams already decided. Screens reach the server only through the oRPC contract and each module's data hooks ([ADR 0002](docs/adr/0002-screens-talk-only-to-the-api-contract.md)). Modules reach core and each other only through typed interfaces and events, never through each other's tables ([ADR 0005](docs/adr/0005-small-core-everything-else-a-module.md)). School logic is plain TypeScript, with one adapter for each outside system.
- Prefer deep modules: a small interface that hides a lot of behaviour. Before you add a module, wrapper or helper, apply the deletion test: would deleting it put the complexity in one place, or only move it? Add it only if it puts it in one place.
- Test through a module's interface, so a refactor that keeps behaviour keeps its tests green.
- Name modules and functions with `GLOSSARY.md` terms. When you need a new domain term, add it to the glossary in the same change.
- Work within the ADRs. When one blocks you, say so and propose reopening it.
- After a module has changed in several pull requests, run `/improve-codebase-architecture` on it and file its findings as issues.

## Agent skills

- **Issue tracker**: GitHub Issues for `Today20092/school-os`, through the `gh` CLI. See `docs/agents/issue-tracker.md`.
- **Triage labels**: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.
- **Domain docs**: single context, one `GLOSSARY.md` and `docs/adr/` at the repo root. See `docs/agents/domain.md`.

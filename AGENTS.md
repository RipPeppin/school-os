# school-os: working rules

Status: planning. No application code yet. The plan is a decision map in this repo's GitHub issues: one issue labelled `wayfinder:map`, with one child issue per decision (labels `wayfinder:research`, `wayfinder:grilling`, `wayfinder:prototype`, `wayfinder:task`).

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

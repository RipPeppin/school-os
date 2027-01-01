# Stopping duplicate work: what T3 Code and others do (checked 2026-12-31)

Marks: **[read]** seen in source or on GitHub. **[inferred]** my conclusion.
T3 Code read at ad49dc16, tear at 056e171. Search counts are GitHub full-text matches, so approximate.

**Not verified:** how T3 Code's private duplicate bot decides, and whether opencode still checks for duplicates. Nothing was installed or run.

**Done since:** `pnpm ticket claim` names work in progress under the same parent ticket, and [Same job?](../branch-workflow.md#same-job) is asked before a ticket, a build and a review. A bot that comments on new pull requests was left out until this proves too little.

## Recommendation

- **Copy:** one agent pass when an issue or PR opens, comparing it with open and recently closed work. Say "same problem as #N" with a hidden marker. Start comment-only.
- **Use today:** `pnpm ticket` (claim, scope overlap, open-PR check) already covers work in progress for your own agents. Keep it. **[read]** docs/agents/issue-tracker.md
- **Gap:** claims warn only on folder overlap, fork contributors cannot add the label, and nothing compares the *problem* of two tickets. **[read]**
- **tear:** skip for now. **TanStack Oracles:** you already depend on 0.0.11 (apps/server, packages/contract). Neither finds duplicates.

## 1. T3 Code (pingdotgg/t3code)

### Short answer
**There is NO duplicate detection in the repository.** No workflow, script, config or skill searches for duplicate or overlapping work. **[read]** (.github, .agents, .macroscope, .coderabbit.config.ts)
**But duplicates are closed, fast and in volume, by automation that is not in the repo.** Comments posted as `juliusmarminge` carry `<!-- factory:duplicate -->`; about 904 issues and 376 PRs. That it is a private agent pipeline is **[inferred]** from the markers, uniform wording, minutes-long latency and "The automated pipeline stopped on this pull request". No `factory:` marker string exists in the repo outside tests using the word "factory". Its prompt and matching method are unknown.

### In the repo [read]
| Thing | What it does |
|---|---|
| [CONTRIBUTING.md](https://github.com/pingdotgg/t3code/blob/main/CONTRIBUTING.md) | "A +1 on an existing PR is ALWAYS better than another PR. Search the open PRs before you start." "Duplicates. Comment with a link to the original issue or PR." Bug fixes only from outsiders; vouched may add small features (3 open max); 3 open PRs per unvouched person; conflicting 7 days idle closes; "Fix one problem"; screenshots for UI; some models refused |
| [bug_report.yml](https://github.com/pingdotgg/t3code/blob/main/.github/ISSUE_TEMPLATE/bug_report.yml) | required checkbox "I searched existing issues and did not find a duplicate." |
| [via-triage.yml](https://github.com/pingdotgg/t3code/blob/main/.github/ISSUE_TEMPLATE/via-triage.yml) | field "Existing issues that look similar, and why this is not a duplicate." |
| [triage/PLAYBOOK.md](https://github.com/pingdotgg/t3code/blob/main/.github/triage/PLAYBOOK.md) | `npx t3 triage` agent on the *reporter's* machine: "Search existing issues"; "Prefer duplicates over new issues" (comment on the existing one) |
| [contribution-triage skill](https://github.com/pingdotgg/t3code/blob/main/.agents/skills/contribution-triage/SKILL.md) | maintainer-run agent checks policy eligibility and "one problem". "Duplicate issue reports do not create multiple problems." It does not look for competing PRs |
| pr-limits.yml + pr-limits.cjs | open limit, rebase window, 72 h close after `triage:closing`; `triage:keep-open` escape; no LLM |
| pr-vouch.yml, issue-vouch.yml | trust labels from VOUCHED.td (mitchellh/vouch); denounced closed |
| pr-size.yml | size:XS..XXL (tests excluded) and a "test suite growth" comment |
| issue-labels.yml, stale-needs-more-info.yml | labels; close "needs more info" after 7 days |
| AGENTS.md | agents: open PR only when asked; "Keep the diff the size of the ask" |
| .macroscope/, .coderabbit.config.ts | review bots held to docs/internals; approvability: changed defaults or new lint suppressions need a human |

### What happens in practice [read]
- Order seen on new PRs: github-actions labels (size, vouch) within seconds, Macroscope "Approvability", CodeRabbit review, thread-transfer and test-count comments, Blacksmith CI failures.
- [#70260](https://github.com/pingdotgg/t3code/pull/70260): opened 20:14, closed 20:20. "#70259 makes the same change and is the one being kept." It also compares the two and asks for a sample.
- [#70289](https://github.com/pingdotgg/t3code/pull/70289): closed in 5 min for a 15-day-older team PR #57929, naming what is distinct and where to discuss it.
- [#70262](https://github.com/pingdotgg/t3code/issues/70262): "This is the same problem as #50849, so I'm closing it in favour of that one. If it is different, say how and it will be reopened." Seen 6 to 23 min after opening on five issues.
- Main already has it: [#69929](https://github.com/pingdotgg/t3code/pull/69929) "Main has the change since #69932 ... I compared both diffs."
- Issue fixed elsewhere: "Fixed by #69377, now on main: ..." (`factory:fixed-by-N`).
- Finished for the author: "merged .../70221, with your commits kept" (`factory:replaced`). Drafts idle 3 days closed (`factory:stale-draft`), a rule CONTRIBUTING.md does not state.
- Risk: [#62757](https://github.com/pingdotgg/t3code/issues/62757) was closed as duplicate; three users said it is a different case and asked to reopen; it is still closed.
- Work in progress: labels `takeover:*` and `pr:*` are set by maintainer tooling, not by repo workflows. I found no check that warns a contributor *before* they start. **[inferred]**
- Root-cause grouping: only pairwise "same problem/same change". No tracking issue per shared cause seen. Not exhaustive.

### Copy / skip
- **Copy:** close or comment with the kept number, the reason, what is distinct, and how to appeal; "main already has it" check; `keep-open` label; "+1 over another PR" line; "why not a duplicate" field in issue form.
- **Skip:** vouch list, open-PR limits, conflict closer (built for thousands of items); auto-close of outsiders without a human reading appeals.

## 2. TanStack Oracles
[Page](https://tanstack.com/oracles/latest), [repo](https://github.com/TanStack/oracles). **[read]**
- Job: testing. "combines property-based testing, model-based testing, fuzzing and mutation testing. You decide the rules; the agent builds checks". `oracle-gaps` CLI lists behaviour no oracle covers. Agent skill `oracles-explore`.
- Maturity: repo created 2026-11-02, `@tanstack/oracles` 0.0.11 (2026-12-24), docs "v0", MIT, ~334 stars. Early.
- Duplicates: nothing to do with them. **Copy:** nothing new; school-os already has two `*.oracle.test.ts` and `oracle:gaps`. Indirect use: a rule stated once as an oracle makes several symptom tickets visibly one bug **[inferred]**.

## 3. anomalyco/tear
[Repo](https://github.com/anomalyco/tear). Exists. **[read]**
- Job: "finding concurrency, state, and protocol bugs" with deterministic and property-based tests, shrinking and replay tokens. Not a duplicate finder.
- Maturity: created 2026-12-10, v0.4.0 (2026-12-16), 2 releases, ~2,400 stars, pushed today. About three weeks old.
- Licence MIT.
- CLI: yes. `npm i -D @anomaly/tear`, `npx tear test x.tear.ts [--replay <token>] --json`; exit 0 pass, 1 fail, 2 inconclusive, 3 error. Agent skill `npx skills add anomalyco/tear --skill tear`. `tear test` needs Bun on PATH.
- **Skip/wait:** very young, adds Bun, overlaps Oracles and your tests. Try only for a real race (for example claim or double-save).

## 4. Others
- **GitHub built in** ([creating an issue](https://docs.github.com/en/issues/tracking-your-work-with-issues/using-issues/creating-an-issue)): "GitHub may suggest potential duplicate issues" while typing, once title is filled and body reaches 100 characters, up to three, non-blocking. Web form only **[inferred]**, so agents using `gh` never see it. `Duplicate of #N` comment marks a duplicate ([docs](https://docs.github.com/en/issues/tracking-your-work-with-issues/administering-issues/marking-issues-or-pull-requests-as-a-duplicate)).
- **anomalyco/opencode:** had `duplicate-issues.yml` (on issue open, an LLM with bash limited to `gh issue*` searched and posted one "might be a duplicate" comment, never closed). **Removed 2026-10-21** (commit c3712e0c, no reason given). [Old file](https://github.com/anomalyco/opencode/blob/c3712e0c~1/.github/workflows/duplicate-issues.yml). Still there: [triage-close-linked.yml](https://github.com/anomalyco/opencode/blob/dev/.github/workflows/triage-close-linked.yml) (on merge, closes extra "Fixes #1, #2" issues and "Supersedes #N" PRs), PR standards require a linked issue, old PRs with under 2 positive reactions are closed, `.opencode/command/issues.md` and a PR-search tool.
  - **Copy:** the comment-only prompt with read-only `gh` permissions; Supersedes closer. **Skip:** reaction-based closing.
- **[pelikhan/action-genai-issue-dedup](https://github.com/pelikhan/action-genai-issue-dedup):** small model screens batches, large model confirms, optional label. MIT, 12 stars, last push 2025-07-30, issues only, GitHub Models. **Copy** the two-stage idea, **skip** the dependency.
- github/gh-aw has `issue-arborist.md` and `duplicate-code-detector.md` (names only, not read).

## Suggested shape for school-os [inferred]
1. In the existing PR/issue workflow that already runs agents, add: list open + last-30-days closed issues and PRs (`gh ... --json number,title,body,files`), ask for "same problem / same files / already on main", post one marked comment.
2. Run it also in `pnpm ticket claim` or at ticket creation, before work starts (T3 Code's visible gap).
3. Let it close only your own agents' drafts; contributors get a comment and you decide.
4. For shared root cause, make it a parent issue with sub-issues (GitHub native).

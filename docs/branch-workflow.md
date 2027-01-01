# Git workflow

One task, one branch, one pull request into `main`. There is no `development` branch and no stacked pull requests unless the owner asks for one, or a child agent's work depends on another unmerged branch (see [Delegated work](#delegated-work)).

## Worktrees

A thread that changes files works in its own worktree, based on the current `main`. Several threads often run at once. If two of them edit the main checkout, one switches the branch under the other, and work gets mixed up or lost.

A thread that only reads, answers questions or plans can stay in the main checkout. It moves to a worktree when it starts to edit.

- **Inside T3 Code:** let T3 create the worktree. A thread that started in the main checkout moves itself with `t3_worktree_handoff` before it edits. T3 runs `pnpm install --frozen-lockfile` when it creates a worktree; if `node_modules` is missing, run it yourself.
- **Outside T3 Code only:** `git worktree add -b <branch> ../school-os-<task> origin/main`, then `pnpm install` in the new folder. An agent running in T3 uses T3's worktree instead.

Keep one branch per worktree, and keep it checked out there until the pull request is open. T3's `pull_request_create` fails with "not checked out in any worktree" otherwise.

Git-ignored files, such as `.env` files, do not reach a new worktree. Copy one from the main checkout if the task needs it, and never commit it.

## Before you start

Check that no one else is building the same thing. Look at open pull requests (`gh pr list`) and remote branches (`git fetch && git branch -r`) for the same area, and build on them instead of starting over. Then claim the issue with `pnpm ticket claim <n> --scope <paths...>` (`pnpm ticket next` lists what is free). It assigns the issue, records your claim, and backs off if another thread got there first; see [Claiming with `pnpm ticket`](agents/issue-tracker.md#claiming-with-pnpm-ticket). After you open the pull request, run `pnpm ticket pr <n> <url>`.

### Same job?

Two features can look different and be the same job. Graduation ([#949](https://github.com/Today20092/school-os/issues/949)) and a new student list ([#950](https://github.com/Today20092/school-os/issues/950)) both give several students a last day, but each pull request built its own way to save it. One ticket per feature hides this, so ask before any code:

1. **Name the job** without the feature's name, and search for it: `git grep`, `gh issue list --state all --search "<words>"` and `gh pr list --state all --search "<words>"`. `pnpm ticket claim` also names work in progress under the same parent ticket, and the merged pull requests that touched your files, with how many were fixes. Read the ones that sound alike, and the files they changed.
2. **Something does it already:** extend that module. If it is in an open pull request, build on that branch or wait for it. Don't write a second one.
3. **Two tickets need it and nothing does it yet:** put the shared piece in the ticket that needs most of it, or in its own ticket, and mark the others as blocked by it (`gh issue edit <n> --add-blocked-by <blocker>`).
4. **Only one feature needs it today:** build it plainly for that one. Share it when the second real use comes.
5. **Write the answer in the ticket**, under "Done when": `Same job: <the job>. Uses <module or pull request>`, or `Same job: <the job>. None found`. `pnpm ticket claim` refuses until you give it with `--same-job`, and saves it on the ticket.

**For a bug**, the job is the rule that went wrong. Find the module that owns the rule and every caller of it (`git grep`), and fix it there, once, so that each feature on top is fixed too. Then check the other callers for the same mistake. If the rule has copies, that is the bug: make the copies use the owner. When the files you claim were mostly fixed rather than extended, say so in the pull request and suggest what the module should hide.

Features that only look alike stay apart: permission slips, surveys and conferences all collect answers from families, but under different rules. Share the rules that are truly the same, such as which parents hear about a student.

Write multi-line issue, comment and pull request bodies to a file and pass `--body-file <file>` to `gh`. Shell heredocs and quoted multi-line strings break on Windows.

## Each task

1. **Commit, never stash.** Every worktree shares the same stash list, so a stash can end up in the wrong task. Commit work in progress instead.
2. **Run `pnpm check`** before you say a change is done. While you edit, `pnpm check:fast` gives quicker feedback ([Agent tools](development.md#agent-tools)).
3. **End with a pull request.** Every code or docs task ends with a signed-off commit (`git commit -s`, see [CONTRIBUTING.md](../CONTRIBUTING.md)) and a pull request to `main`. Opening a pull request is safe. Nothing reaches `main` until CI passes and it merges.
4. **Get CI green.** Watch the pull request's checks and fix failures until they pass.
5. **Get a cold review.** Every change that isn't docs-only needs a recorded `PASS` from the [cold verifier](#cold-verifier).
6. **Turn on auto-merge.** Queue the pull request with `gh pr merge --auto --merge`. GitHub merges it once CI passes; you don't need to ask the owner first. Advance a local `main` with `git pull --ff-only`, and never force-push it.
7. **Clean up.** After the merge, remove the worktree (through T3, or `git worktree remove <path>`) once it has no uncommitted or unmerged work. GitHub deletes the remote branch.

### Cleaning up worktrees

`pnpm worktrees` (or `pnpm worktrees status`) lists every worktree with its branch, the state of that branch's newest pull request, its count of uncommitted files and whether it has `node_modules`, then says whether it can be pruned. `pnpm worktrees prune` previews the cleanup and changes nothing; `pnpm worktrees prune --apply` does it. Prune removes a worktree, its branch and its `pnpm dev` and browser check databases only when the worktree is clean and its pull request merged at the commit it has checked out. A worktree that a failed removal emptied of every file counts as clean. It keeps the main checkout, the worktree you run it from, and any worktree that is dirty, detached, has an open, closed or no pull request, or was reused for new commits after its pull request merged. It also deletes local branches whose remote branch is gone when their pull request merged at the branch's tip, and forgets worktrees whose folder no longer exists. It drops every `pnpm dev` and browser check database (`school_os_dev_<hash>`, `school_os_e2e_<hash>` and their `_control` and `_new`) whose worktree no longer exists, such as one T3 or `git worktree remove` deleted; a separate clone of the repo on the same PostgreSQL counts as gone, and `pnpm dev` and the browser checks seed its databases again. Another thread may still be working in a merged worktree, so read the preview before you apply it.

## Delegated work

A child agent follows the same steps and opens its own pull request. T3 makes a child's worktree from the parent's commit, which can be far behind, so its brief starts with `git fetch` and `git switch -c <branch> origin/main`. If its work depends on another unmerged branch, it bases its branch on that one and opens a draft pull request against it. An orchestrator's brief always asks the child for a pull request and its URL.

## Cold verifier

The author knows what the code is meant to do, so they read past what it does. Before auto-merge, a fresh agent reviews the pull request without that knowledge.

1. **Start it.** Run a new local subagent in the same worktree, with no inherited conversation (not a fork). Give it only this, so that your own view doesn't steer it: "Read `.claude/skills/verify-school-os/SKILL.md`, section Cold review, and review pull request #N for issue #M."
2. **Act on the verdict.** On `PASS`, turn on auto-merge. On `FIX`, check each finding against the code, fix the real ones, answer the others with a reason, push, and start another fresh verifier with the earlier findings and your answers.
3. **Record each verdict**, `PASS` or `FIX`, for the commit the verifier read. Write its findings to a file, then run:

   ```sh
   pnpm cold-review <PR> <reviewed commit> PASS <notes.md>
   ```

   It posts the notes with the verdict and commit on the pull request and sets the `cold-review` status. It refuses when that commit is no longer the head.
4. **Stop after three rounds.** If the third verdict is still `FIX`, leave auto-merge off (`gh pr merge <N> --disable-auto` if it is on), and hand it to the owner.

A child agent that may not start subagents leaves auto-merge off, and the agent that gave it the task runs the verifier.

### The `cold-review` status

`.github/workflows/cold-review.yml` sets this commit status on the head of every open pull request, using only `main`'s code. It always compares with `main`, whatever branch the pull request goes into. It runs after each `DCO` run and every 15 minutes:

- **Docs-only: green by itself.** That means only text and pictures in `docs/`, `README.md`, `CONTRIBUTING.md` and `PRODUCT.md`. Agent instructions, docs that a check or the website reads (`READ_BY_CODE` in `scripts/cold-review/cold-review.ts`), `GLOSSARY.md`, translations and help pages count as code. A moved file counts under its old name too, and a file counts even when a later commit on the branch puts it back.
- **Anything else: pending** until someone with write access records a `PASS` for that commit. A `FIX` turns it red. A new push needs a new `PASS`, also when it only merges `main`.
- **Dependabot** changes the lockfile or a workflow, so its pull requests wait for a recorded review as well.

A contributor without write access can't set it. A fork can add its own job named `cold-review`, and GitHub accepts that job until the status is there, so never merge a pull request that has no recorded verdict or docs-only status yet. All agents share the owner's GitHub account, so it catches a forgotten review, not an agent that records one that never happened.

If a pull request has no `cold-review` status, run the workflow by hand: `gh workflow run cold-review.yml`.

## Sensitive files

Some files can expose records, lose data or switch off a check when they are wrong:

- access rules and sign-in: `apps/server/src/access.ts`, `apps/server/src/auth.ts`
- exports: `apps/server/src/exports.ts`
- database schemas and migrations: `apps/server/src/db/*-schema.ts`, `apps/server/drizzle/`
- the checks themselves: `.github/`, `scripts/ci-jobs.ts`, `scripts/cold-review/`, `.oxlintrc.json`, `tsconfig*.json`, `scripts/check-*`, `scripts/architecture.test.ts`, `scripts/guard/`

Agents review these; the owner doesn't read code. A pull request that changes one needs a `PASS` from the [cold verifier](#cold-verifier), which reads it against [Privacy rules](privacy.md). A change that weakens a check (deletes or skips a test, loosens a lint rule, adds to an allowlist or baseline) needs the verifier to say why the old rule was wrong; "so CI passes" is not a reason.

## What a merge runs

- CI (`.github/workflows/ci.yml`) runs `pnpm check`, `pnpm build` and the browser, demo and image jobs.
- A pull request runs only the CI jobs its files can affect; [`scripts/ci-jobs.ts`](../scripts/ci-jobs.ts) holds the list. Plain docs need none (`README.md` needs `test`), and a file it doesn't know runs them all. App code (`apps/web`, `apps/server`, `modules/`, `packages/`) still runs every app check. `main` always runs everything, and so does a pull request into another branch. If you make a job read a file it didn't read before, check that its rule still holds.
- When that CI run on `main` passes, its commit is deployed to the website (`deploy-site.yml`) and [the public demo](development.md#the-public-demo) (`deploy-demo.yml`). If CI fails, both keep their last version: rerun the failed job, or merge the fix. A commit is skipped when a newer one has passed or was deployed by hand, since runs can finish out of order. To deploy the tip of `main` without waiting for CI, run `gh workflow run deploy-site.yml --ref main` (or `deploy-demo.yml`). No school's server deploys from here, and there are no tags or releases. For version numbers, stages and releases, see [the versioning policy](releasing.md).

## Weekly look back

Once a week an agent samples what merged, to turn repeated mistakes into checks. The owner can schedule it in T3 Code with the prompt "Do the weekly look back in `docs/branch-workflow.md`."

1. **Sample.** List the week's merges with `gh pr list --state merged --search "merged:>=<date>" --limit 100`. Read five, or all if there are fewer: the ones that changed sensitive files or had `FIX` verdicts or failed CI first, then at random.
2. **Look for repeats.** Read the commits after the first push, the review comments, the failed checks and any follow-up fix. Note each correction or workaround, and search older pull requests for the same one.
3. **Turn each repeat into a check** that fails on the mistake: a type, a lint rule, `scripts/architecture.test.ts` or a test. Open one small pull request per check, or an issue when it is bigger than that. Add a line to `AGENTS.md` only when no check can catch it.
4. **Report** the pull requests read, the repeats found and the links. "No repeats" is a fine result.

These pull requests follow the same rules as any other; checks are [sensitive files](#sensitive-files), so they need the cold verifier.

## Repository settings

- `main` needs a pull request and passing `check`, `signoff`, `image` and `cold-review`, for admins too. Force pushes and deleting `main` are blocked.
- A branch does not have to be up to date with `main` before it merges. CI runs again on `main` after each merge, so a conflict shows there, and with many open pull requests this saves a round of updates and re-runs for each one. Deploys wait for that CI run ([What a merge runs](#what-a-merge-runs)); turn the rule on if one ever doesn't.
- Auto-merge is on, and merged branches are deleted.
- Keep the source of `cold-review` at "any source": the workflow sets it as GitHub Actions, and a recorded verdict as the person who ran the command.

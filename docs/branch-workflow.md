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

Write multi-line issue, comment and pull request bodies to a file and pass `--body-file <file>` to `gh`. Shell heredocs and quoted multi-line strings break on Windows.

## Each task

1. **Commit, never stash.** Every worktree shares the same stash list, so a stash can end up in the wrong task. Commit work in progress instead.
2. **Run `pnpm check`** before you say a change is done. While you edit, `pnpm check:fast` gives quicker feedback ([Agent tools](development.md#agent-tools)).
3. **End with a pull request.** Every code or docs task ends with a signed-off commit (`git commit -s`, see [CONTRIBUTING.md](../CONTRIBUTING.md)) and a pull request to `main`. Opening a pull request is safe. Nothing reaches `main` until CI passes and it merges.
4. **Get CI green.** Watch the pull request's checks and fix failures until they pass.
5. **Get a cold review.** A change to server logic, permissions, migrations or a screen needs a `PASS` from the [cold verifier](#cold-verifier) first. A docs-only or copy-only change skips this step.
6. **Turn on auto-merge.** Queue the pull request with `gh pr merge --auto --merge`. GitHub merges it once CI passes; you don't need to ask the owner first, unless it changes [sensitive files](#sensitive-files). Advance a local `main` with `git pull --ff-only`, and never force-push it.
7. **Clean up.** After the merge, remove the worktree (through T3, or `git worktree remove <path>`) once it has no uncommitted or unmerged work. GitHub deletes the remote branch.

### Cleaning up worktrees

`pnpm worktrees` (or `pnpm worktrees status`) lists every worktree with its branch, the state of that branch's newest pull request, its count of uncommitted files and whether it has `node_modules`, then says whether it can be pruned. `pnpm worktrees prune` previews the cleanup and changes nothing; `pnpm worktrees prune --apply` does it. Prune removes a worktree, its branch and its `pnpm dev` databases only when the worktree is clean and its pull request merged at the commit it has checked out. A worktree that a failed removal emptied of every file counts as clean. It keeps the main checkout, the worktree you run it from, and any worktree that is dirty, detached, has an open, closed or no pull request, or was reused for new commits after its pull request merged. It also deletes local branches whose remote branch is gone when their pull request merged at the branch's tip, and forgets worktrees whose folder no longer exists. Another thread may still be working in a merged worktree, so read the preview before you apply it.

## Delegated work

A child agent follows the same steps and opens its own pull request. T3 makes a child's worktree from the parent's commit, which can be far behind, so its brief starts with `git fetch` and `git switch -c <branch> origin/main`. If its work depends on another unmerged branch, it bases its branch on that one and opens a draft pull request against it. An orchestrator's brief always asks the child for a pull request and its URL.

## Cold verifier

The author knows what the code is meant to do, so they read past what it does. Before auto-merge, a fresh agent reviews the pull request without that knowledge.

1. **Start it.** Run a new local subagent in the same worktree, with no inherited conversation (not a fork). Give it only this, so that your own view doesn't steer it: "Read `.claude/skills/verify-school-os/SKILL.md`, section Cold review, and review pull request #N for issue #M."
2. **Act on the verdict.** On `PASS`, turn on auto-merge. On `FIX`, check each finding against the code, fix the real ones, answer the others with a reason, push, and start another fresh verifier with the earlier findings and your answers.
3. **Stop after three rounds.** If the third verdict is still `FIX`, leave auto-merge off (`gh pr merge <N> --disable-auto` if it is on), comment the open findings on the pull request, and hand it to the owner.

A child agent that may not start subagents leaves auto-merge off, and the agent that gave it the task runs the verifier.

A `PASS` is a review by an agent. It never stands in for `human-approved`: a change to sensitive files needs both, the verifier first.

## Sensitive files

A pull request that changes a file in [`.github/CODEOWNERS`](../.github/CODEOWNERS) (access rules, sign-in, exports, database schemas and migrations, CI and the checks themselves) needs the owner to read it first. The `sensitive-paths` check fails, names the files, and passes once the `human-approved` label is on the pull request.

- **Agents never add `human-approved`**, through `gh`, the API or a browser, even to unblock a merge. Once the cold verifier passes, turn on auto-merge as usual, tell the owner which files need reading, and stop there. Nothing in GitHub can tell an agent's label from the owner's, because both use the owner's account, so this rule is the gate.
- **Every push removes the label**, so push everything before asking for a review. Reopening a closed pull request removes it too.
- To change the list, edit `CODEOWNERS`. The check reads the list from `main`, so the new list counts from the next pull request. An edit to the workflow file itself runs at once, so read those changes with extra care.

## What a merge runs

- CI (`.github/workflows/ci.yml`) runs `pnpm check` and `pnpm build` on every pull request and on every push to `main`.
- Nothing deploys yet, and there are no tags or releases. For version numbers, stages and releases, see [the versioning policy](releasing.md).

## Weekly look back

Once a week an agent samples what merged, to turn repeated mistakes into checks. The owner can schedule it in T3 Code with the prompt "Do the weekly look back in `docs/branch-workflow.md`."

1. **Sample.** List the week's merges with `gh pr list --state merged --search "merged:>=<date>" --limit 100`. Read five, or all if there are fewer: the ones that changed sensitive files or had `FIX` verdicts or failed CI first, then at random.
2. **Look for repeats.** Read the commits after the first push, the review comments, the failed checks and any follow-up fix. Note each correction or workaround, and search older pull requests for the same one.
3. **Turn each repeat into a check** that fails on the mistake: a type, a lint rule, `scripts/architecture.test.ts` or a test. Open one small pull request per check, or an issue when it is bigger than that. Add a line to `AGENTS.md` only when no check can catch it.
4. **Report** the pull requests read, the repeats found and the links. "No repeats" is a fine result.

These pull requests follow the same rules as any other, and most will need the owner, because checks are [sensitive files](#sensitive-files).

## Repository settings

- `main` needs a pull request and passing `check`, `signoff` and `image` jobs. The owner adds `sensitive-paths` to that list once, after creating the `human-approved` label; until then the check warns but does not block. Force pushes and deleting `main` are blocked.
- A branch does not have to be up to date with `main` before it merges. CI runs again on `main` after each merge, so a conflict shows there, and with many open pull requests this saves a round of updates and re-runs for each one. Turn the rule on if a deploy ever runs from `main` without waiting for that CI run.
- Auto-merge is on, and merged branches are deleted.

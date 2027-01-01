# Issue tracker: GitHub

Issues and specs for this repo live as GitHub issues. Use the `gh` CLI for all operations.

## Conventions

- **Create an issue**: `gh issue create --title "..." --body-file <file>`. Write a multi-line body to a file (in your scratchpad) with your file tool, then pass `--body-file`. Shell heredocs and quoted multi-line `--body` strings break on Windows. `gh issue comment`, `gh pr create` and `gh pr comment` take `--body-file` too.
- **Read an issue**: `gh issue view <number> --json number,title,body,labels,comments`.
- **List issues**: `gh issue list --state open --json number,title,body,labels,comments --jq '[.[] | {number, title, body, labels: [.labels[].name], comments: [.comments[].body]}]'` with appropriate `--label` and `--state` filters.
- **Make an issue a sub-issue of a parent**: `gh issue create --parent <parent> ...`, or `gh issue edit <parent> --add-sub-issue <child>` afterwards (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<parent>/sub_issues -F sub_issue_id=<child-db-id>` (database id, as in **Blocking** below). Without sub-issues, put `Part of #<parent>` at the top of the child body.
- **Blocking**: GitHub's **native issue dependencies**, the canonical, UI-visible representation. Add an edge with `gh issue create --blocked-by <n>,<n> ...` or `gh issue edit <child> --add-blocked-by <blocker>` (`gh` 2.94+). Older `gh`: `gh api --method POST repos/<owner>/<repo>/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-db-id>`, where `<blocker-db-id>` is the blocker's numeric **database id** (`gh api repos/<owner>/<repo>/issues/<n> --jq .id`, _not_ the `#number` or `node_id`). Where dependencies aren't available, fall back to a `Blocked by: #<n>, #<n>` line at the top of the child body. A ticket is unblocked when every blocker is closed.
- **Count open blockers**: `gh api repos/<owner>/<repo>/issues/<n> --jq .issue_dependencies_summary.blocked_by` (open blockers only; 0 means startable). `gh issue view <n> --json blockedBy` also lists closed blockers, so filter it: `--jq '[.blockedBy.nodes[] | select(.state == "OPEN")] | length'`.
- **Comment on an issue**: `gh issue comment <number> --body "..."` for one line, `--body-file <file>` for more.
- **Apply / remove labels**: `gh issue edit <number> --add-label "..."` / `--remove-label "..."`
- **Close**: post the explanation with `gh issue comment <number> --body "..."`, then `gh issue close <number>`. On an already-closed issue, `gh issue close --comment` drops the comment and still exits 0.

Infer the repo from `git remote -v`; `gh` does this automatically when run inside a clone.

File issues only into `Today20092/school-os`. In a fork, `gh` can default to the upstream parent, so before the first `gh issue create` of a session, check the target with `gh repo view --json nameWithOwner` and confirm it with the user if it is not their repo.

## Claiming with `pnpm ticket`

Several agent threads run at once, and all of them act as the same GitHub account, so an `@me` assignee can't tell them apart. Claim, renew and release tickets with `pnpm ticket` instead of assigning by hand.

| Command                                | What it does                                                                                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm ticket next [--map <n>]`         | Ready tickets (`ready-for-agent`, open, unassigned, no open blocker, no claim, no open PR), then active claims, open PRs with the folders they touch, and overlaps. `--map` limits it to a map's sub-issues. |
| `pnpm ticket claim <n> --scope <paths...> --same-job "<answer>"` | Claims the ticket for 4 hours. Declare the folders or files you expect to change. Exits 2 if it is already claimed or an open PR closes it, 3 if another thread won the race; pick another ticket in both cases. Shows tickets in progress under the same parent and the merged pull requests on those files. Without `--same-job` it claims nothing and exits 4: read what it shows, answer [Same job?](../branch-workflow.md#same-job), and run it again. |
| `pnpm ticket heartbeat <n>`            | Renews your claim for 4 hours. Run it when a task runs long.                                                                                        |
| `pnpm ticket pr <n> <url>`             | Attaches your pull request. A claim with an open PR does not expire.                                                                                |
| `pnpm ticket status`                   | Active and expired claims, open PRs, overlaps between claim scopes and PR files, and ready tickets.                                                 |
| `pnpm ticket release <n> [--reason "..."]` | Releases your claim and unassigns the ticket.                                                                                                     |
| `pnpm ticket reap`                     | Releases claims that expired with no open PR, left behind by crashed or cancelled threads.                                                           |

Add `--json` to any command for machine-readable output.

How it works: a claim is a trail of `<!-- school-os:claim {...} -->` comments on the issue (claim, heartbeat, pr, release), each holding the claim ID, the agent (the worktree folder, or `TICKET_AGENT`), the branch, the scope, the times and the PR URL. Every reader folds the trail in comment order, so all agree on the winner. `claim` posts its comment, reads the trail back, and deletes its comment if an earlier live claim landed first. The winner then gets the `agent:claimed` label and the `@me` assignee. Both need write access to the repository; from a fork the command warns that it could not add them and the claim still holds: a second `claim` is refused. `next` and `status` find claims by the label, so they show such a ticket as free. Lease times use GitHub's comment timestamps. A claim warns, but doesn't refuse, when its scope overlaps another claim or an open PR; two branches that both add a Drizzle migration (`apps/server/drizzle`) conflict, so pick other work or coordinate.

## Pull requests as a triage surface

**PRs as a request surface: no.** _(Set to `yes` if this repo treats external PRs as feature requests; `/triage` reads this flag.)_

When set to `yes`, PRs run through the same labels and states as issues, using the `gh pr` equivalents:

- **Read a PR**: `gh pr view <number>`, then `gh pr view <number> --comments` (off a TTY, `--comments` prints only the comments, not the body), and `gh pr diff <number>` for the diff.
- **List external PRs for triage**: `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open' --jq '.[] | select(.author_association | IN("OWNER","MEMBER","COLLABORATOR") | not) | {number, title, author: .user.login, author_association, labels: [.labels[].name]}'`.
- **Comment / label / close**: `gh pr comment`, `gh pr edit --add-label`/`--remove-label`, `gh pr close`.

GitHub shares one number space across issues and PRs, so a bare `#42` may be either: resolve with `gh pr view 42` and fall back to `gh issue view 42`.

## When a skill says "publish to the issue tracker"

Create a GitHub issue.

## When a skill says "fetch the relevant ticket"

Read it as in **Read an issue** above.

## Wayfinding operations

Used by `/wayfinder`. The **map** is a single issue with **child** issues as tickets.

- **Map**: a single issue labelled `wayfinder:map`, holding the Notes / Decisions-so-far / Fog body. `gh issue create --label wayfinder:map`.
- **Child ticket**: an issue linked to the map as a GitHub sub-issue (see **Make an issue a sub-issue of a parent**). Where sub-issues aren't enabled, add the child to a task list in the map body and put `Part of #<map>` at the top of the child body. Labels: `wayfinder:<type>` (`research`/`prototype`/`grilling`/`task`). Once claimed, the ticket is assigned to the driving dev.
- **Blocking**: see **Blocking** under Conventions.
- **Frontier query**: list the map's open sub-issues with no assignee and no open blocker, in map order; the first wins. `gh api --paginate repos/{owner}/{repo}/issues/<map>/sub_issues --jq '.[] | select(.state == "open" and (.assignees | length) == 0 and .issue_dependencies_summary.blocked_by == 0) | "#\(.number) \(.title)"'`. Without sub-issues, read the children from the map's task list instead, and drop any with an assignee or an open issue in its `Blocked by` line.
- **Claim**: `pnpm ticket claim <n> --scope <paths...> --same-job "<answer>"`, the session's first write (see [Claiming with `pnpm ticket`](#claiming-with-pnpm-ticket)). `pnpm ticket next --map <map>` runs the frontier query and also skips claimed tickets.
- **Resolve**: `gh issue comment <n> --body-file <answer-file>`, then `gh issue close <n>`, then append a context pointer (gist + link) to the map's Decisions-so-far.

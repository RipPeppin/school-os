# Contributing with an AI agent

You can contribute to school-os without writing code by hand. Your job is then to choose the right task, give the agent a clear goal, and make it prove the result. This page works for Codex, Claude Code, Copilot and others.

Climb these steps in order. Each one is only useful when the one before it is a habit.

## Before you start

A skill is a set of instructions that an agent loads when a task needs it. The ones our rules depend on [come with the repo](../.claude/skills/README.md), so there is nothing to install for them: `ux-intent` for anything people see, `codebase-design` for a new or changed module, and `verify-school-os` for checking a screen. Install these extra ones once. The installer asks which agent you use.

```sh
npx skills add Today20092/skills --skill web-ui-accessibility --global
npx skills add t3dotgg/tstack --skill babysit-pr --skill modernize --skill leaving-pr-comments --global
npx skills add mattpocock/skills --skill pr --global
```

| Skill | Use it for |
| --- | --- |
| `web-ui-accessibility` | Screens that work with a keyboard, a phone and a screen reader. |
| `modernize` | A pull request that fell behind `main`: should it still exist, and how do you update it? |
| `babysit-pr` | Following a pull request until its checks pass and every review finding is answered. |
| `pr` | A pull request description that shows the change, the proof before and after, and how risky the merge is. |
| `leaving-pr-comments` | Comments your agent posts for you. `modernize` and `babysit-pr` use it. |

The rules in this repo win when a skill says something different.

### See what a change can break

Code relies on other code. Change one part, and a screen you never opened can stop working. [CodeGraph](https://github.com/colbymchenry/codegraph) maps those links on your own computer, so your agent can ask "who uses this?" before it edits. It is free and open source, and optional.

```sh
npm install -g @colbymchenry/codegraph
codegraph telemetry off
codegraph init --local-only --yes .
```

Then tell your agent:

```text
Before you change a shared function or component, run codegraph sync, then
codegraph impact <name> -f <file>. Confirm the list with git grep. Match the
affected files to screens in docs/agents/feature-map.md, and tell me which
screens we must check.
```

The agent runs these commands itself, so you don't need an MCP server. (An MCP server is a small program that gives an agent extra tools.) One MCP server is worth adding when your agent guesses how a library works: [Context7](https://github.com/upstash/context7) gives it the current documentation. Set it up with `npx ctx7 setup --codex` or `npx ctx7 setup --claude`, and sign in when it asks.

## How to prompt

Most of a good prompt is written before you type it. An agent does its best work when the project tells it the rules, the ticket tells it the goal, and one command tells it whether it is right. With those in place, a prompt of 20 words is enough. Without them, a long prompt still gets a guess.

Prepare the workspace first:

- a fresh branch from the latest `main`, with the app and its tests running
- one ticket with a "Done when" list
- a new session for a new task, so old mistakes and old plans don't leak in

Then tell the agent:

1. **Who and what.** "A teacher on a phone needs to see who is absent", not "add a component".
2. **How good.** Name a screen or product that does it well.
3. **What not to touch**, and what must keep working.
4. **How it proves the result**: a command, a screenshot or a test.
5. **When to ask you.** For example: "Decide names and small details yourself. Ask me before you change what people can see or do."

While it works:

- Ask "is there a simpler way?" before you ask for details.
- Ask it to show you, or to explain it without code words, until you can judge the result yourself.
- When it reports a scary problem, ask who would really meet it.
- When it goes wrong twice, stop correcting it. Start a new session with a better task.
- Ask for one thing at a time. In a list of five requests, one gets lost.

Put the prompt you started with in your pull request description, without private details. Reviewers can then help you with the prompt, not only with the code.

## 1. Give it a clear task

Start from one open issue. If there is none, ask in the issue or in [Ideas](https://github.com/Today20092/school-os/discussions/categories/ideas) first, so you don't build something nobody needs. Then ask for a plan before any code:

```text
Read AGENTS.md and issue #<N>, with its comments. Check that main and the open
pull requests don't already do this. Change nothing yet.

Tell me in plain words: who has this problem, what they will see when it is
fixed, which files you will change, and how you will prove each "Done when"
line. Ask me about anything the issue leaves open.
```

Read the plan. If you can't explain it to a friend, ask the agent to make it simpler.

## 2. Finish before you start something new

Have at most two pull requests open. A pull request is finished when CI is green, it has no conflict with `main`, and every review finding is fixed or answered.

After each push:

```text
Wait for CI on pull request #<N>. For each red check, read its log and tell me
whether our change caused it. Fix what we caused. If it is a known flaky test,
link its issue. Then show me the final list of checks.
```

## 3. Make it prove the result

An agent often says "done" when the code looks right. Ask to see it work.

The tests and the browser checks need PostgreSQL, which `pnpm db:up` starts in Docker. Set that up once ([Run it on the server](development.md#run-it-on-the-server)): it saves more time than any prompt. If you can't, open the pull request as a draft and let CI run the checks.

```text
Run pnpm check. For each screen we changed, follow
.claude/skills/verify-school-os/SKILL.md: open it as a person who may use it and
as one who may not, in English and Arabic, at phone and computer size. Also check
it with nothing to show and when loading fails.

Show me the output and the screenshots. If you could not run a check, write
"not run" and why. Never report it as passed.
```

Look at the screenshots yourself. Would a busy teacher understand them?

### A new feature: explain it and show it

A change is a new feature when people can do or see something they could not before, whatever its title says. The owner decides whether the app gets it, from the pull request alone and without reading code. **A contributor's new feature merges only after the owner says yes.** Bug fixes and small improvements don't wait.

Give this to your agent before it opens the pull request:

```text
This is a new feature. Start the pull request description with:

## What it is
What a person can do now that they could not do before. No code words.
## Who has this problem
Which person at the school, and what happens to them today without it.
## Why add it
Why it is worth having, the ticket it comes from, and what we left out.
## Screens
A screenshot of every screen this adds or changes, with the feature in use:
phone and computer width, and one in Arabic. For a screen that already existed,
show before and after side by side in ONE picture, with a red box around what
changed. Write under each picture which screen it is, who sees it and what to
look for in the box.
## Checked
What you did in the running app, as whom, and what happened. Write "not run"
and why for anything you did not check.

Then add the Merge Danger section from the pr skill. Screens and Checked are its
evidence, so don't write that twice.

Find the screens in docs/agents/feature-map.md. Take the pictures from the
running app on the fake school with:
  pnpm verify:screen --route <path> --as <personId> --viewport phone --screenshot <file.png>
Open the menu or dialog first when the feature is inside one. Take the same view
on main for "before", then join the two:
  pnpm compare:shots --before <main.png> --after <new.png> --out <both.png>
    --box x,y,width,height --before-box x,y,width,height --crop x,y,width,height
--box marks the change, --before-box the same place before, and --crop zooms in on
the part that matters, so the text is readable. Numbers are pixels of the picture.
Never post the before and after as two pictures. Look at each picture before you
use it: can someone see the change in five seconds? Upload them with
  gh pr create --body-file <file> --attach <file.png>
or gh pr edit / gh pr comment with --attach, once per picture. Keep the
picture files out of the commit.
```

## 4. Get a cold review

The agent that wrote the code reads past its own mistakes. Open a **new** session, without the old conversation, and give it only this:

```text
Read .claude/skills/verify-school-os/SKILL.md, section Cold review, and review
pull request #<N> for issue #<M>. Change nothing.
```

Fix what would go wrong for a real person. Answer a far-fetched case with one sentence instead of more code. Stop after three rounds and ask for help on the pull request.

The `cold-review` check on your pull request stays yellow until a maintainer records a review of your newest commit ([how it works](branch-workflow.md#the-cold-review-status)). You can't turn it green yourself, and you don't need to.

## 5. Turn a repeated mistake into a check

When an agent makes the same mistake twice, don't only correct it again. Ask:

```text
This mistake has happened before: <links>. What is the strongest way to stop it:
a type, a lint rule or a test? Show me that the check fails on the mistake and
passes without it.
```

Put it in its own pull request. Add a line to `AGENTS.md` only when no check can catch the mistake.

## 6. Run several agents

Do this last. Give each agent its own issue and its own [worktree](branch-workflow.md#worktrees), and pick issues that touch different folders. If your open pull requests start to pile up, go back to one agent.

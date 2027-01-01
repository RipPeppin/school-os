# Contributing

school-os is in alpha: the app and its server run on a fake school, and no school uses it yet. Most help right now is ideas and feedback, not code.

- **Feature ideas and problems.** Start a thread in [Ideas](https://github.com/Today20092/school-os/discussions/categories/ideas).
- **Questions.** Ask in [Q&A](https://github.com/Today20092/school-os/discussions/categories/q-a).
- **Pilot schools and testers.** Reply to the [pilot post](https://github.com/Today20092/school-os/discussions/58).

Issues hold the project's own decisions (the [decision map](https://github.com/Today20092/school-os/issues/1)), so please start in Discussions.

## From idea to ticket

Agents build fast, so the slow part is agreeing on what to build. That happens before any code.

1. **Post the idea** in [Ideas](https://github.com/Today20092/school-os/discussions/categories/ideas): who has the problem, and what they would see when it is solved. Your agent can post it for you.
2. **An agent answers within minutes**, for the maintainer: whether the app or a ticket already covers it, and what is still unclear. Reply in the thread. Today it answers the maintainer and regular contributors; other threads wait for a person.
3. **The maintainer says yes or not now.** Nobody builds it before that.
4. **A yes becomes a ticket** with a "Done when" list, a ["Same job" line](docs/branch-workflow.md#same-job) and the label `ready-for-agent`. Its first line says who it is offered to. Claim it with `pnpm ticket claim <n>` before you start.

Something that already exists and goes wrong needs no yes: it becomes a ticket straight away.

## Never post real people's data

Don't put real student, parent or staff information in issues, discussions, commits, screenshots or test data. Use made-up names and numbers.

## Sign off every commit

This project uses the [Developer Certificate of Origin](https://developercertificate.org/) (DCO). When you sign off a commit, you state that you wrote the change or have the right to submit it under the project's licence, [AGPL-3.0](LICENSE).

To sign off, commit with `-s`:

```sh
git commit -s -m "docs: fix a typo in the roadmap"
```

Git adds a line with the name and email from your Git settings:

```
Signed-off-by: Your Name <you@example.com>
```

If you forgot, add the line to your last commit with `git commit --amend -s --no-edit`. For several commits, run `git rebase --signoff origin/main`.

We won't merge a pull request that has a commit without a sign-off. Dependabot's dependency updates are the one exception: a bot can't make the statement, and a maintainer reviews each one before it merges.

## Pull requests

- Before you start on an issue, claim it with `pnpm ticket claim <n> --scope <paths>`. It first shows related work and asks whether [this is the same job](docs/branch-workflow.md#same-job) as something that exists; answer with `--same-job`. Build on what is there instead of adding a second solution. The claim is saved on the issue, so other contributors and agents see it is taken ([issue tracker](docs/agents/issue-tracker.md#claiming-with-pnpm-ticket)).
- Keep each pull request to one change, and run `pnpm check` before you open it. The tests need PostgreSQL ([Run it on the server](docs/development.md#run-it-on-the-server)).
- Follow [AGENTS.md](AGENTS.md). It holds the working rules for people and AI agents alike.
- If an AI agent writes your code, read [Contributing with an AI agent](docs/working-with-agents.md). It has prompts to paste.
- Write commit messages as `type: summary`, for example `docs: add attendance research note`.
- Write pull request titles the same way. The site's [What's new](https://school-os-site.ayoub-abedrabbo.workers.dev/changes/) page shows the title of each `feat`, `fix` and `perf` pull request that changes the app, so write it for school staff: say what changed for them, in plain words.

<h1 align="center">school-os</h1>

<p align="center">A free, open-source school platform: classes, grades, attendance, family messages and records in one place.</p>

<p align="center">
  <a href="docs/roadmap.md"><img alt="Status: planning" src="https://img.shields.io/badge/Status-Planning-C4A7E7?style=for-the-badge&amp;logo=github&amp;labelColor=493267"></a>
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/License-AGPL--3.0-F4C98B?style=for-the-badge&amp;labelColor=75512B"></a>
  <a href="https://github.com/Today20092/school-os/discussions"><img alt="GitHub Discussions" src="https://img.shields.io/badge/Discussions-Open-B5DFE8?style=for-the-badge&amp;logo=github&amp;labelColor=29626B"></a>
</p>

<p align="center">
  <a href="https://github.com/Today20092/school-os/discussions/58"><b>Join the pilot</b></a> ·
  <a href="https://github.com/Today20092/school-os/discussions/categories/ideas">Suggest a feature</a> ·
  <a href="docs/roadmap.md">Roadmap</a> ·
  <a href="docs/features.md">Features</a> ·
  <a href="https://github.com/Today20092/school-os/issues/1">Decision map</a>
</p>

<p align="center">
  <img src="docs/images/why-school-os.svg" width="1200" height="600" alt="Today, parents, students, teachers and the office each check up to four tools: School Pro, Google Classroom, Word and Excel files, email and WhatsApp. With school-os, everyone signs in to one platform with a gradebook, attendance, messages, calendar, Hifdh tracking, report cards, billing and admissions.">
</p>

> [!NOTE]
> school-os is in planning. There is no app for schools yet, only a developer skeleton that runs on fake data. Watch the repo, or reply to the [pilot post](https://github.com/Today20092/school-os/discussions/58) to try it early.

## Why we are building it

We started school-os because our local school uses outdated software, and the only other option we found was Canvas. At that school, the work is spread across tools that don't connect.

- **Teachers enter grades twice.** They grade in Google Classroom, then type the same grades into School Pro.
- **Parents can't see grades.** Google Classroom has no parent logins in any edition. Parents get email summaries without grades.
- **Notices are split.** Some go by email and some by WhatsApp, so families miss them, and there is no single record of what the school sent.
- **Schedules are copied by hand.** About 45 Word copies of one Excel schedule exist, and the copies disagree.
- **The current system is closed.** School Pro has no public API, and its price and data export are unclear.

The paid platforms that do the whole job charge every year, per student or per staff member. school-os will be free.

## What school-os will be

- **One place.** Classes, assignments and grades sit next to attendance, report cards, admissions and billing.
- **A login for everyone.** Parents, students, teachers and the office each get their own home screen.
- **Modules.** A school turns on only the parts it needs, from a [list of planned modules](docs/features.md).
- **Built for Islamic schools too.** Hifdh progress, the Islamic calendar and Arabic are planned modules.
- **Free and open source.** AGPL-3.0, and a school can run it on its own server.
- **Works with what schools use.** It connects through open standards (OIDC sign-in, OneRoster, LTI 1.3, iCal) and to Google Workspace. See the [integrations](https://github.com/Today20092/school-os/issues/57) we plan.

## What we care about

- **The technology stays out of the way.** Learning, grading, quizzes and talking with parents should be easy, so people can focus on the real work, not on figuring out the app.
- **Anyone can use it.** Young students, parents and people who aren't comfortable with technology can find their way. Advanced users still get the features they need.
- **Fast and light.** Everything feels snappy on Chromebooks, phones and modern computers.
- **Easy to run.** Simple to host, upgrade and move to another server.
- **Quick to improve.** We collect feedback fast and ship updates often.

Read the full list in [What we care about](docs/principles.md).

## What we considered instead

We looked at the main options before deciding to build. Each one solves part of the problem.

| Option | What it does well | Why it is not enough |
| --- | --- | --- |
| **Google Classroom**, free or paid edition | Assignments and grading, tied to Google Docs | Learning only. No parent logins, attendance, report cards or billing. Its grade export does not support School Pro. |
| **Keep School Pro** and add a Classroom sync | Already covers the office work, including Hifdh | Closed, with no public API. Teachers still use two systems, and messages stay split. |
| **Canvas** or **Moodle** | Full, open-source learning platforms | They don't keep student records such as admissions, billing, attendance registers or report cards. |
| **Gibbon**, **RosarioSIS**, **openSIS** | Free, open-source student record systems | Gibbon has no API, GPA or Hifdh module. RosarioSIS charges for lesson plans, parent email and online payment. openSIS Classic has no billing. |
| **FACTS**, **Veracross**, **Sycamore** | Complete paid school systems | Closed, and paid per student. Sycamore lists about $12,000 a year for 250 students. |
| **Islamic-school apps** (Muntazim, Qaf) | Hifdh tracking | Hosted only, and not shown to cover a full school system. |

No option gives learning and student records together, free, open source and self-hostable. That gap is why school-os exists.

## Roadmap

<p align="center">
  <img src="docs/images/roadmap.svg" width="1200" height="236" alt="Six stages: Planning (now), Alpha with fake data only, Pilot with a few teachers and families at one school, Beta with that whole school and then a few others, 1.0 for any school, and Later for features schools ask for.">
</p>

The [roadmap](docs/roadmap.md) lists what each stage contains. [Versioning and releases](docs/releasing.md) explains what each stage promises.

## Get involved

- **Pilot schools and testers.** Reply to the [pilot post](https://github.com/Today20092/school-os/discussions/58) with your role, your kind of school and what you use today.
- **Feature ideas.** Start a thread in [Ideas](https://github.com/Today20092/school-os/discussions/categories/ideas).
- **Decisions.** Each open decision is an issue on the [decision map](https://github.com/Today20092/school-os/issues/1). Once made, it becomes a record in `docs/adr/`.
- **Code and docs.** Read [CONTRIBUTING.md](CONTRIBUTING.md). Every commit needs a sign-off line.

Please don't post real student, parent or staff information anywhere in this repo.

## How it is built

AI agents will write and maintain the code. Agents follow [AGENTS.md](AGENTS.md). The screens are a React app ([ADR 0001](docs/adr/0001-frontend-stack.md)) that talks only to a typed API contract ([ADR 0002](docs/adr/0002-screens-talk-only-to-the-api-contract.md)). The server is still an open decision, so generated fake data answers the contract for now.

### Run it locally

You need Node.js 24 or later and pnpm 11.

```sh
pnpm install
pnpm dev      # opens the app on http://localhost:5173, also on your network
pnpm check    # format, lint, types and tests: the same checks CI runs
pnpm build    # production build in apps/web/dist
pnpm openapi  # writes packages/contract/openapi.json from the contract
```

All names in the app are generated. Never load real student, parent or staff data.

## Licence

[GNU AGPL-3.0](LICENSE). Anyone who runs a changed copy of school-os as a service must share their changes.

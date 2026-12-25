<h1 align="center"><a href="https://school-os-site.ayoub-abedrabbo.workers.dev"><img src="brand/media/readme.svg" width="1200" alt="school-os"></a></h1>

<p align="center"><strong>Classes, grades, attendance and family messages in one place.</strong><br>Free, open source and built for schools to run on their own servers.</p>

<p align="center">
  <a href="docs/roadmap.md"><img alt="Status: alpha" src="https://img.shields.io/badge/Status-Alpha-FFAD56?style=for-the-badge&amp;logo=github&amp;labelColor=242329"></a>
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/License-AGPL--3.0-FFD4A4?style=for-the-badge&amp;labelColor=242329"></a>
  <a href="https://github.com/Today20092/school-os/discussions"><img alt="GitHub Discussions" src="https://img.shields.io/badge/Discussions-Open-FFE9CF?style=for-the-badge&amp;logo=github&amp;labelColor=242329"></a>
</p>

<p align="center">
  <a href="https://github.com/Today20092/school-os/discussions/58"><b>Join the pilot</b></a> ·
  <a href="https://school-os-demo.ayoub-abedrabbo.workers.dev"><b>Try the demo</b></a> ·
  <a href="https://school-os-site.ayoub-abedrabbo.workers.dev">Website</a> ·
  <a href="https://github.com/Today20092/school-os/discussions/categories/ideas">Suggest a feature</a> ·
  <a href="docs/roadmap.md">Roadmap</a> ·
  <a href="https://school-os-site.ayoub-abedrabbo.workers.dev/features/">Features</a> ·
  <a href="https://school-os-site.ayoub-abedrabbo.workers.dev/changes/">What's new</a> ·
  <a href="https://github.com/Today20092/school-os/issues/1">Decision map</a> ·
  <a href="brand/README.md">Brand kit</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/screenshots/teacher-home-dark.webp">
    <img src="docs/images/screenshots/teacher-home.webp" width="1440" height="900" alt="A teacher's home screen: today's six classes, each with a Take attendance button, quizzes waiting to be graded, new messages from parents, and upcoming school events.">
  </picture>
</p>

> [!NOTE]
> school-os is in alpha. The server, sign-in and the pilot's daily work (grades, attendance, messages, calendar) are built and tested on fake data. The owner is now testing it in each role, and the pilot at one school starts when the school approves it. Watch the repo, or reply to the [pilot post](https://github.com/Today20092/school-os/discussions/58) to try it early.

## The goal

We want school-os to be the easiest school software to use, for teachers, parents, students and administrators.

Nobody should have to work out how to enter a grade, leave a comment or get the report they need. You open school-os, do what you came to do, and go back to teaching and talking with students.

## A school day in school-os

These are screens from the alpha. The school, the people and the grades are all made up. Select a picture to see it full size.

<table>
  <tr>
    <td width="50%" valign="top">
      <b>Teachers</b><br>
      Type a score and press Enter. It saves and moves to the next student.<br><br>
      <a href="docs/images/screenshots/teacher-gradebook.webp"><img src="docs/images/screenshots/teacher-gradebook.webp" width="1440" height="900" alt="A Math 7 gradebook: one row per student with their average, final grade and scores, and missing work marked in red."></a>
    </td>
    <td width="50%" valign="top">
      <b>Parents</b><br>
      See how each child is doing, and what would raise a grade.<br><br>
      <a href="docs/images/screenshots/parent-grades.webp"><img src="docs/images/screenshots/parent-grades.webp" width="1440" height="900" alt="A parent's grades page with a button for each of three children, a grade for every class, a chart of one grade over time, and the work due next."></a>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <b>Students</b><br>
      See what is missing, what is due next and recent grades.<br><br>
      <a href="docs/images/screenshots/student-home.webp"><img src="docs/images/screenshots/student-home.webp" width="1440" height="900" alt="A grade 7 student's home screen: a to-do list with missing work first, then work by due date, beside recent grades and announcements."></a>
    </td>
    <td width="50%" valign="top">
      <b>Administrators</b><br>
      See today's absences, post announcements and export the register.<br><br>
      <a href="docs/images/screenshots/principal-home.webp"><img src="docs/images/screenshots/principal-home.webp" width="1440" height="900" alt="A principal's home screen: today's absences (everyone is here) with an Export register button, a Send emergency alert button, announcements with a New announcement button, and upcoming events."></a>
    </td>
  </tr>
</table>

## Why we are building it

We started school-os because our local school uses outdated software, and the only other option we found was Canvas. At that school, the work is spread across tools that don't connect.

- **Teachers enter grades twice.** They grade in Google Classroom, then type the same grades into School Pro.
- **Parents can't see grades.** Google Classroom has no parent logins in any edition. Parents get email summaries without grades.
- **Notices are split.** Some go by email and some by WhatsApp, so families miss them, and there is no single record of what the school sent.
- **Schedules are copied by hand.** About 45 Word copies of one Excel schedule exist, and the copies disagree.
- **The current system is closed.** School Pro has no public API, and its price and data export are unclear.

<p align="center">
  <a href="docs/images/why-school-os.svg"><img src="docs/images/why-school-os.svg" width="1200" height="600" alt="Today, parents, students, teachers and the office each check up to four tools: School Pro, Google Classroom, Word and Excel files, email and WhatsApp. The goal is for everyone to sign in to one platform with a gradebook, attendance, messages, calendar, Hifdh tracking, report cards, billing and admissions."></a>
</p>

The paid platforms that do the whole job charge every year, per student or per staff member. school-os is free to run yourself, with every feature. If you want us to host it, the [Plans page](https://school-os-site.ayoub-abedrabbo.workers.dev/plans/) shows the price.

## What school-os will be

- **One place.** Classes, assignments and grades sit next to attendance, report cards, admissions and billing.
- **A login for everyone.** Parents, students, teachers and the office each get their own home screen.
- **Modules.** A school turns on only the parts it needs, from a [list of planned modules](docs/features.md).
- **Built for Islamic schools too.** The app runs in English and Arabic. Hifdh progress, the Islamic calendar and more Arabic writing tools are planned modules.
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
  <a href="docs/images/roadmap.svg"><img src="docs/images/roadmap.svg" width="1200" height="236" alt="Six stages: Planning (done), Alpha with fake data only (now, in its self-test), Pilot with a few teachers and families at one school, Beta with that whole school and then a few others, 1.0 for any school, and Later for features schools ask for."></a>
</p>

Planning is done and the alpha is built. Its last step is a [self-test](docs/roadmap.md#self-test): the owner works through a full school day as a teacher, a student, a parent and the principal before the pilot starts. The [roadmap](docs/roadmap.md) lists what each stage contains. [Versioning and releases](docs/releasing.md) explains what each stage promises.

## Get involved

- **Pilot schools and testers.** Reply to the [pilot post](https://github.com/Today20092/school-os/discussions/58) with your role, your kind of school and what you use today.
- **Feature ideas.** Start a thread in [Ideas](https://github.com/Today20092/school-os/discussions/categories/ideas).
- **Decisions.** Each open decision is an issue on the [decision map](https://github.com/Today20092/school-os/issues/1). Once made, it becomes a record in `docs/adr/`.
- **Code and docs.** Read [CONTRIBUTING.md](CONTRIBUTING.md). Every commit needs a sign-off line.
- **Sponsor the work.** Give once or monthly through [GitHub Sponsors](https://github.com/sponsors/Today20092). school-os stays free either way.

Please don't post real student, parent or staff information anywhere in this repo.

## How it is built

AI agents write and maintain the code, and follow [AGENTS.md](AGENTS.md).

<p align="center">
  <a href="docs/images/architecture.svg"><img src="docs/images/architecture.svg" width="1200" alt="Architecture: in the browser, screens call data hooks, which call one typed API contract. On a server install, the school-os modules and core answer the contract and keep each school's data in its own PostgreSQL database; the admin command line upgrades it and backups go to disk or S3 storage. In development and tests, the same server answers it, on PostgreSQL seeded with a generated fake school."></a>
</p>

- **One fixed seam.** The screens are a React app ([ADR 0001](docs/adr/0001-frontend-stack.md)) that talks only to a typed oRPC contract ([ADR 0002](docs/adr/0002-screens-talk-only-to-the-api-contract.md)). The server answers it everywhere: on a real install, and in development and tests on PostgreSQL seeded with a generated fake school.
- **A TypeScript server.** Hono, oRPC, Drizzle, pg-boss and Better Auth ([ADR 0010](docs/adr/0010-typescript-backend.md)), with one PostgreSQL database per school ([ADR 0004](docs/adr/0004-one-database-per-school.md)).
- **A small core and modules.** Sign-in, people, roles and the audit log are core; grades, attendance, messages and the rest are modules ([ADR 0005](docs/adr/0005-small-core-everything-else-a-module.md)).
- **One Docker image.** An admin command line installs, upgrades, backs up and restores it ([ADR 0008](docs/adr/0008-install-and-admin-command-line.md), [deploy guide](docs/deploy.md)).

[Decisions](docs/adr/README.md) lists every decision and the pull request that made it.

### Run it locally

You need Node.js 24 or later, pnpm 11, and Docker for PostgreSQL.

```sh
pnpm install
pnpm db:up    # starts the shared PostgreSQL container
pnpm dev      # seeds the fake school, starts the server, and opens the app on http://localhost:5173
pnpm check    # format, lint, types and tests: the same checks CI runs
pnpm build    # production build in apps/web/dist
pnpm openapi  # writes packages/contract/openapi.json from the contract
```

To run the server on its own, see [Run it on the server](docs/development.md#run-it-on-the-server).

All names in the app are generated. Never load real student, parent or staff data.

## Licence

[GNU AGPL-3.0](LICENSE). Anyone who runs a changed copy of school-os as a service must share their changes.

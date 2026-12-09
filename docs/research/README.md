# Research

The research behind school-os's plan. Each note answers one question, cites a source for each fact, and lists what it could not verify at the top. Decisions are made on the map ([#1](https://github.com/Today20092/school-os/issues/1)), not in these notes; a note's "verdict" or "analysis" section is a recommendation.

Notes are dated in their file names. Versions, prices and activity figures are as of that date.

## Why school-os, and what it must do

| Note | Question | What it found | Fed |
|---|---|---|---|
| [Canvas features](2026-12-08-canvas-lms-features.md) | What does Canvas do, and how does it connect to Google Workspace? | The full Canvas feature list, what is open source versus paid or hosted-only, and that its Google Calendar "sync" is a one-way calendar feed that can lag 24 hours. | [Feature list](../features.md) |
| [Google Classroom](2026-12-08-google-classroom-capabilities.md) | What can Classroom do, and can it end double grade entry? | Classroom has no parent logins, report cards, attendance or school-wide gradebook, and its grade export does not support School Pro. | Why a new platform |
| [Roles and student-record features](2026-12-08-school-platform-roles-and-sis-features.md) | What does each role need, and what does School Pro do that Canvas does not? | School Pro's feature floor, Florida reporting rules, and a pain-ordered module list. | [Roadmap](../roadmap.md), pilot ([#4](https://github.com/Today20092/school-os/issues/4)) |

## Architecture

| Note | Question | What it found | Fed |
|---|---|---|---|
| [Module architecture](2026-12-08-school-platform-module-architecture.md) | How should modules work so a role never sees or downloads what it cannot use? | A module manifest read as data, permissions that build each person's menu, modules that own their tables, and one gradebook interface for every grade source. | Modules ([#8](https://github.com/Today20092/school-os/issues/8)) |
| [Peer-to-peer and multiple servers](2026-12-08-p2p-and-multi-server-hosting.md) | Should iroh or Pears hold school data? | No: student records need one authority that can correct, revoke and delete. "Multiple servers" means a database replica and off-site backups. | Closed ([#19](https://github.com/Today20092/school-os/issues/19)) |
| [Hosting and licensing](2026-12-08-school-platform-hosting-and-licensing.md) | How should schools install, upgrade and back up, and which licence? | One Docker image with Compose, an admin command line built for agents, one copy per school for paid hosting, and AGPL-3.0. | Ops ([#11](https://github.com/Today20092/school-os/issues/11)), licence ([#12](https://github.com/Today20092/school-os/issues/12)) |
| [T3 Code theming](2026-12-09-t3code-theming.md) | How does T3 Code define, apply, share and version themes, and what should school, class and personal theming copy? | One versioned JSON file with about 60 colour roles plus free CSS, no contrast check and no migrations. Copy the file, the seed-to-palette generator and the shared parser; replace raw roles and CSS with bounded seeds proven to pass contrast. | Theming plan |

## Stack

| Note | Question | What it found | Fed |
|---|---|---|---|
| [Backend stack](2026-12-08-school-platform-backend-stack.md) | Which language and backend libraries, and where does Effect fit? | TypeScript with Hono, oRPC, Zod, Drizzle, PostgreSQL, pg-boss and Better Auth. Effect 4 is stable, but its server parts are still marked unstable. | Backend ([#6](https://github.com/Today20092/school-os/issues/6)) |
| [Frontend stack](2026-12-08-school-platform-frontend-stack.md) | Which frontend libraries for a fast, accessible, right-to-left app? | React, Vite and TanStack Router, Base UI, TanStack Table, Schedule-X, Tiptap, and an installable web app first. | Frontend ([#7](https://github.com/Today20092/school-os/issues/7)) |
| [Laravel Rust, ui-sdk and oxc](2026-12-08-laravel-rust-ui-sdk-oxc.md) | Are these three new tools worth adopting? | Laravel Rust: not yet. ui-sdk: keep Base UI. oxc: yes, for linting and formatting. | [#3](https://github.com/Today20092/school-os/issues/3) |
| [Server frameworks, Go and Rust](2026-12-08-server-frameworks-go-rust.md) | Would Laravel Go, Laravel Rust or another compiled stack beat TypeScript? | Keep TypeScript. Laravel Go (beta since 2026-12-02) is the runner-up once it reaches 1.0. Go or Rust would not remove TypeScript. | Survey ([#21](https://github.com/Today20092/school-os/issues/21)) |
| [TypeScript full-stack options](2026-12-08-typescript-fullstack-options.md) | Does one TypeScript framework or platform beat assembling the pieces? | No. NestJS 12 came closest; each option misses something we need. | [#21](https://github.com/Today20092/school-os/issues/21) |
| [TanStack Start as the server](2026-12-08-tanstack-start-as-server.md) | Can TanStack Start be the whole server? | No: it has no sign-in, database, jobs or public API. It can replace Hono as the web host, with oRPC, Better Auth and Zero mounted inside it. | Backend ([#6](https://github.com/Today20092/school-os/issues/6)) |
| [Databases and sync](2026-12-08-databases-and-sync-2026.md) | Does anything new beat PostgreSQL, Drizzle, pg-boss and Zero? | No, for a TypeScript server. PostgreSQL 19 is out. A Go or Rust server would mean PowerSync or Electric. | Database ([#5](https://github.com/Today20092/school-os/issues/5)), sync ([#15](https://github.com/Today20092/school-os/issues/15)) |
| [Zero sync engine risks](2026-12-08-zero-sync-engine-risks.md) | What are Zero's risks, and should version 1 use it? | Do not use Zero in version 1: it rejects saves while offline, and its permissions filter rows, not columns. Instead: oRPC with TanStack Query, a saved cache, and queued saves for attendance and grades. | Sync ([#15](https://github.com/Today20092/school-os/issues/15)) |
| [Frontend and mobile options](2026-12-08-frontend-and-mobile-options.md) | Is TanStack still best, and how do we get one UI on web and phones? | Keep TanStack. Installable web app, then Capacitor. Expo Exact: watch, not now. | Frontend ([#7](https://github.com/Today20092/school-os/issues/7)) |
| [TanStack libraries](2026-12-08-tanstack-libraries.md) | Which TanStack libraries should school-os use, does TanStack DB tie us to a backend, and is Oracles ready? | Use Router, Query, Table, Virtual, Form and Charts now. Adopt DB at 1.0; it works with any API. Oracles is 0.0.1 (alpha): try it on the gradebook maths once that code exists. Astro is not for the app; Starlight may suit the help site. | Frontend ([#7](https://github.com/Today20092/school-os/issues/7)), sync ([#15](https://github.com/Today20092/school-os/issues/15)) |
| [Code-quality guardrails](2026-12-08-code-quality-guardrails.md) | Which checks should every change pass, and which tool does each? | Put module-boundary rules, stricter types and one `pnpm check` in the first scaffold PR. Adopt contract tests over HTTP, Paraglide and en/ar parity, RTL and axe checks, dependency and licence review, Knip and Lefthook as features arrive. Trial Schemathesis, Betterleaks and Squawk. | Guardrails ([#16](https://github.com/Today20092/school-os/issues/16)) |

## Messages and connections

| Note | Question | What it found | Fed |
|---|---|---|---|
| [Messaging and notifications](2026-12-08-school-os-messaging-and-notifications.md) | How should announcements, messages and alerts reach people? | Messages stored in PostgreSQL, live on screen, Web Push and an email copy; staff chat stays in Zulip. | [#27](https://github.com/Today20092/school-os/issues/27), [#28](https://github.com/Today20092/school-os/issues/28) |
| [Novu or built-in notifications](2026-12-08-notifications-novu-vs-built-in.md) | Use Novu for the inbox and settings, or build a small module? | Build a small module: Novu adds MongoDB, Redis and four containers (about 12 GB RAM), and its free edition lacks translated content. Use PostgreSQL, pg-boss, Nodemailer and web-push. | [#27](https://github.com/Today20092/school-os/issues/27) |
| [Integrations and standards](2026-12-08-school-platform-integrations.md) | Which sign-in, Google, standards and payment connections, and how? | Better Auth for sign-in, Google API scopes, OneRoster over LTI for today's tools, Stripe, and that Step Up has no API. | [Integrations catalogue](../integrations.md), [#57](https://github.com/Today20092/school-os/issues/57) |

## Privacy and records

| Note | Question | What it found | Fed |
|---|---|---|---|
| [Privacy rules](2026-12-08-privacy-rules.md) | Which privacy laws apply to a private school, and what should school-os do about who sees what, retention, breaches and AI vendors? | FERPA applies only with Education Department funds, but we build to it anyway. COPPA binds the operator, and since 2025 needs a written security program and retention policy. State breach laws set the deadlines (Florida: 30 days, 10 days for a vendor). The note gives a per-role access table, retention defaults, audit log contents, a breach runbook and a vendor checklist. | Privacy rules ([#24](https://github.com/Today20092/school-os/issues/24)) |
| [Florida report cards and transcripts](2026-12-08-florida-report-cards-and-transcripts.md) | What does Florida law, the Step Up scholarships and Bright Futures require of a private school's report cards, progress reports, attendance, transcripts and record retention? | Florida sets no report card, grading scale or transcript format. It does require a daily attendance register and permanent records (courses, grades, days present) handed to the district if the school closes. Scholarship schools owe parents a written progress report each quarter and send grade 3-10 test scores to FSU by August 15; Step Up gets enrollment and invoices, not grades. Bright Futures needs the school to enter grade 9-12 courses and service hours into FDOE's system, which computes an unrounded weighted GPA from 16 core credits by Course Code Directory level. No retention period applies; keep permanent fields forever. | Report cards (map [#1](https://github.com/Today20092/school-os/issues/1)) |
| [Florida Bright Futures requirements](2026-12-08-florida-bright-futures-requirements.md) | What does each Bright Futures award require now, what changed in 2022-2026, and what must a private high school and its students do? | FAS 3.50 and FMS 3.00 weighted GPA on 16 core credits, SAT, ACT or CLT cutoffs (class of 2027: 1330 / 29 / 95 and 1190 / 24 / 82), 100 or 75 hours; Gold Seal awards need career credits or CAPE credits. New: paid hours (2022-23), CLT (2023-24), optional ACT Science, AP Capstone for FAS (2025-26), 75 volunteer hours for Gold Seal from the class of 2028. Nothing found for 2026. The school registers, enters data and approves and documents hours; the student files the FFAA by August 31. | Transcripts / Bright Futures checklist (map [#1](https://github.com/Today20092/school-os/issues/1)) |

## Kept in the pilot school's private repo

These notes are about the pilot school as a school, not about school-os, so they stay in the pilot school's private repo (`05-research/`): the Florida student-privacy notes (`2026-11-30-florida-student-privacy.md`, `2026-12-08-florida-privacy-for-school-os.md`), the earlier platform options note (`2026-11-30-platform-technology-options.md`), the school stack and student-system notes (`2026-12-07-unified-school-stack.md`, `2026-12-07-sis-alternatives-to-gibbon.md`), and the pilot school's tools map (`01-tech/tools-map.md`).

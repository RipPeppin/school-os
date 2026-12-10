# Features

This file lists every feature school-os plans to have. It groups them into the core, which every school gets, and modules, which a school turns on. [The roadmap](roadmap.md) is built from this list.

**The stages are proposals.** The pilot decision ([#4](https://github.com/Today20092/school-os/issues/4)) decides them. Other open decisions on the map ([#1](https://github.com/Today20092/school-os/issues/1)) can move a feature too.

The facts behind this list are in these research notes in [`research/`](research/README.md). They give the sources, so the rows below do not:

- Canvas features: [`2026-12-08-canvas-lms-features.md`](research/2026-12-08-canvas-lms-features.md)
- Google Classroom features: [`2026-12-08-google-classroom-capabilities.md`](research/2026-12-08-google-classroom-capabilities.md)
- Roles, School Pro and student-record features (the "roles note"): [`2026-12-08-school-platform-roles-and-sis-features.md`](research/2026-12-08-school-platform-roles-and-sis-features.md)
- Module architecture: [`2026-12-08-school-platform-module-architecture.md`](research/2026-12-08-school-platform-module-architecture.md)
- Integrations: [`2026-12-08-school-platform-integrations.md`](research/2026-12-08-school-platform-integrations.md)

## Problems this solves

These are the problems at the pilot school, the first school to use school-os. Other schools have many of the same ones.

- **Teachers enter grades twice.** They grade in Google Classroom, then type the same grades into School Pro.
- **School work is in too many places.** School Pro, Classroom, Word and Excel files, email and WhatsApp each hold part of the picture, and none of them join up.
- **Parents cannot sign in to Classroom.** Guardians get email summaries with no grades. To see grades, they must ask their child or the teacher.
- **Notices are split between email and WhatsApp.** People miss emails, and there is no single record of what the school told a family.
- **Schedules are retyped by hand.** About 45 class, teacher, duty, cover and exam schedules are Word copies of one Excel master, and the copies disagree.
- **Attendance lives in two places.** School Pro and Word sheets both hold it.
- **Forms exist in many copies.** There are about 12 copies of the incident form, and most forms are printed.
- **Hifdh progress is hard for parents to see.** Only School Pro's Hifdh part shows it, and nobody has recorded whether staff use it.
- **School Pro is old and closed.** Its data export and price are unknown, and it does not connect to the other tools.
- **Nobody knows where to check.** Assignments and events are spread across School Pro, Classroom, Gmail, WhatsApp and College Board. Students pass assignments to each other on WhatsApp, and those outside the chat miss them. A student proposed one shared calendar for teachers' events.
- **Parents don't see notifications.** Staff say this is the biggest problem.
- **Teachers who used Canvas miss having it all in one place:** messages, calendar, lessons and a to-do list, up to date for every class and synced to Google Calendar.
- **New tools need teaching.** Rollout needs workshops for teachers and for parents (see the [roadmap](roadmap.md)).

## What Canvas has that we will skip, and why

| Canvas feature | Why we skip it |
|---|---|
| Blueprint courses, course templates, Commons | Built for large districts that push one course to many teachers. A small school copies a course instead. |
| Course pacing, Mastery Paths | Few K–12 schools use self-paced or branching courses. |
| Moderated, anonymous and peer grading | Built for universities. |
| ePortfolios | Instructure itself retires them on 30 December 2026. |
| Conferences (video) and Collaborations (shared documents) | Google Meet and Google Docs already do this. We link to them. |
| Canvas Studio, New Analytics, Canvas Data, Live Events | Paid or hosted-only services. Our data export and API cover the need. |
| Plagiarism platform | Not open source in Canvas. Add an outside tool later if teachers ask. |
| 38 places for outside tools | Too many promises to keep. We start with a few and add one only when a second module needs it. |
| Student-to-student chat | A safety and child-privacy risk for children under 13. Parents keep their own WhatsApp groups. |
| Native phone apps | An installable web app gives push alerts on iPhone and Android. A store app waits until parents show they need one. |

## How to read the tables

- **Roles:** P = parent, K5 = student K–5, 612 = student 6–12, T = teacher, A = admin or office, H = host (the person who runs the server).
- **Found in:** Canvas, School Pro, Classroom (Google Classroom), or new (none of the three has it).
- **Stage (proposed):** alpha, pilot, beta, 1.0 or later. The stages are defined in [releasing.md](releasing.md). A module's stage is the stage of its first feature. Some of its features come later.

## Core

The core is what every school gets and no school turns off. Every module depends on it.

### Platform

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Many schools on one install | Every record carries a school ID, so one server can host many schools and keep their data apart. | H | new | alpha |
| Module switches per school | An admin turns each module on or off for the school. | A, H | new | alpha |
| Show only what a person can use | A module a person cannot use never shows in their menu and never loads on their device. | all | new | alpha |
| Admin command line | Install, upgrade, back up, restore and roll back from one command line, with output an agent can read. | H | new | alpha |
| Backup before every upgrade | Each upgrade takes a backup first, so the school can go back. | H | new | pilot |
| Fake data for development | Builds a fake school with fake people, so no real data is needed to build or test. | H | new | alpha |
| Feedback button | A button on every screen sends a note and the page it came from. It goes away when beta ends. | all | new | pilot |
| Theming per school | Each school sets its name, logo and colours. The product itself stays neutral. | A, H | new | pilot |
| Installable web app | Families and staff add the site to their phone's home screen and get push alerts. | P, 612, T, A | Canvas, School Pro, Classroom (all three have store apps) | pilot |
| Translation-ready from day one | Launches in English, but every piece of text comes from translation files and every layout works right to left, so Arabic and other languages need no rework later. | all | new | pilot |
| Mixed Arabic and English text | Text that mixes Arabic and English shows in the right direction anywhere it appears. | all | new | pilot |
| Accessible screens | Every screen meets WCAG 2.2 AA, so it works with a keyboard and a screen reader. | all | Canvas (has a checker) | pilot |
| Full data export | An admin downloads all of the school's data as files, so the school can leave at any time. | A, H | School Pro | pilot |
| Health alerts | The host gets an alert when backups, email, push or sign-in fail. | H | new | pilot |
| System health screen | One screen shows the last backup, failed jobs, email and push delivery, and disk space. | H | new | beta |
| Upgrade test with restore | Each release is tested by restoring a backup of the previous version and upgrading it. | H | new | beta |
| Help site | A separate docs website with how-to guides for each role. It also serves as the knowledge the in-app helper uses. | all | Canvas | beta |
| Help from each screen | Each screen links to its "how do I…" help. | all | Canvas | beta |
| Contributor docs and runbooks | Guides for outside contributors and step-by-step runbooks for running a server, so the project does not depend on one person. The licence is AGPL-3.0; contribution sign-off and name protection are still open ([#12](https://github.com/Today20092/school-os/issues/12)). | H | new | beta |
| Agent-ready actions | Everything a person can do on screen is also available to AI agents. People connect the agent they already use (ChatGPT, Claude or any other) to the school's MCP server, which follows the current MCP specification and sits on the app's own API. WebMCP or ui-sdk's agent bridge may come later (research: [`research/2026-12-08-laravel-rust-ui-sdk-oxc.md`](research/2026-12-08-laravel-rust-ui-sdk-oxc.md)). Tracked in [#30](https://github.com/Today20092/school-os/issues/30). | T, A, H | new | 1.0 |
| Ask about my class | A teacher asks their agent "how is my class doing?", "what is working and what isn't?" or "who is falling behind?" and gets an answer built from the class's grades, rubric scores, missing work and attendance. | T, A | new | 1.0 |
| Bulk changes and reports by agent | An agent makes batch changes (move students, fix names, set due dates) and builds reports on request. | T, A | new | 1.0 |
| School agent policy | Agent access is off until the school turns it on. The admin approves each agent app (for example education accounts whose vendor does not train on school data), chooses which roles may connect (teachers and admins first; parents and students only once the privacy rules cover them), which modules and data an agent may reach, and whether it may change anything or only read. Health, behaviour and billing data stay closed to agents unless the admin opens that module. | A | new | 1.0 |
| In-app helper | A helper in the app does tasks on request, such as "rename all these students" or "import my class from Classroom". Teachers can also connect their own AI tools. | T, A | new | 1.0 |
| Agent safety rules | An agent acts only with the signed-in person's permissions, narrowed by the school agent policy. Bulk changes show a preview and need confirmation. Every agent change is in the audit log and can be undone. | all | new | 1.0 |
| Import students, families, classes and grades | Brings in students, families, classes, rosters and grades from School Pro, Google Classroom and other systems: CSV files at least, and the Classroom API where it helps. The pilot cannot start without it. What School Pro can export is still open ([#17](https://github.com/Today20092/school-os/issues/17)). Children who share a parent email or phone join one family; anything uncertain goes to the office to confirm before the import finishes, and nothing merges silently. | A, H | new | pilot |

### Sign-in and accounts

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Google sign-in | Staff and students sign in with their school Google account. Only the school's domain can sign in. | K5, 612, T, A, H | Canvas, Classroom | pilot |
| Parent sign-in without a password | Parents sign in with a link sent by email, or with a passkey. | P | new | pilot |
| Accounts managed by the office | The office adds, changes and closes accounts for staff, students and parents. | A | School Pro, Canvas | pilot |
| Other sign-in providers | A school can use Microsoft sign-in or its own sign-in service (any OIDC provider; no SAML, see [#10](https://github.com/Today20092/school-os/issues/10)). | all | Canvas | later |

### People, families and roles

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| People records | One record for each student, parent and staff member. | A | School Pro, Canvas | pilot |
| Family links | Links each student to one or more parents or guardians. | P, A | School Pro, Canvas | pilot |
| Sibling switcher | A parent with several children switches between them in one tap. | P | new | pilot |
| Home screen per role | Each person opens to what needs their attention now. For a parent, that is messages, attendance, grades and money due, per child. | all | new | pilot |
| Built-in roles | Parent, student, teacher, admin and host roles, each with sensible permissions. | A, H | School Pro, Canvas | pilot |
| Principal permission | Everything an admin can do, including making and closing staff accounts. | A | School Pro, Canvas | pilot |
| Office permission | Enrolment, family records, attendance corrections and announcements. | A | School Pro | pilot |
| Billing permission | Tuition, invoices and payments. Teachers never see a family's balance. | A | School Pro | 1.0 |
| Custom roles | The school makes its own roles, for example a registrar, by choosing permissions. | A, H | School Pro, Canvas | beta |
| Parent updates own details | Parents correct contact and medical details. The office approves each change. | P, A | new | 1.0 |

### School years, classes and enrolment

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| School years, terms and grading periods | Sets the year, its terms and its quarters with start and end dates. | A | Canvas, School Pro, Classroom (paid) | pilot |
| Grade levels, courses and sections | Sets the grade levels, the courses, and the sections (classes) of each course. | A | Canvas, School Pro, Classroom | pilot |
| Enrolment | Puts students in sections and gives each section its teachers, including co-teachers. | A | Canvas, School Pro, Classroom | pilot |
| New school year | Promotes students, archives last year's classes and copies courses forward. | A, H | School Pro, Classroom (copy class) | beta |
| Archived classes | Past classes stay readable but cannot be changed. | T, A | Canvas, Classroom | beta |

### Notifications

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| In-app inbox | Every notice lands in the person's inbox, which is the record. | all | Canvas | pilot |
| Email copy | Each notice can also go by email. | P, T, A | Canvas, School Pro, Classroom | pilot |
| Push alerts | Each notice can also go as a push alert to the installed web app (Web Push; iPhone needs iOS 16.4 or later and the app on the home screen). | P, 612, T, A | Canvas, School Pro | pilot |
| Emergency text alerts | Closures, lockdowns and storm days skip quiet hours and reach every parent by SMS, including parents without the app. Emergencies only. The SMS provider and its cost are open. | P, A | Canvas, School Pro | pilot |
| Live on screen | A new message or notice appears on an open page at once, through the sync engine or a server push. Every notice is a row in the database. | all | Canvas | pilot |
| Notification settings | Each person chooses, per kind of notice, to get it now, in a daily summary or not at all. | all | Canvas | beta |

Build or reuse: Novu (MIT core, enterprise parts under another licence) could supply the inbox, daily summaries and settings. Compare it with a small built-in version once the stack is chosen. Research: [`research/2026-12-08-school-os-messaging-and-notifications.md`](research/2026-12-08-school-os-messaging-and-notifications.md).

### Privacy and data rules

These rules come from the pilot school's private repo, `05-research/2026-11-30-florida-student-privacy.md`. Schools that host their own copy inherit them, so the docs explain them too. COPPA applies to commercial vendors that serve children under 13. Whether FERPA and Florida s. 1006.1494 apply to a private school depends on federal funding and public-school scope; an attorney should confirm. This is research, not legal advice.

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Who-can-see-what table | One written table says which role sees which kind of data. Permissions follow it. | A, H | new | pilot |
| Retention and deletion | Sets how long each kind of record is kept, and deletes a family's data on schedule when it leaves. | A, H | new | pilot |
| Photo consent | Records whether each family allows photos of their child, and hides photos where it does not. | P, A | new | pilot |
| Breach response plan | A written plan for a data breach: who is told, how fast, and what is done. | A, H | new | pilot |
| No student data to AI vendors without a contract | Student data goes to an AI vendor only under a school contract that bans training on it and ads, and requires deletion. | A, H | new | pilot |

### Records, files and connections

[integrations.md](integrations.md) lists the software schools already use and how school-os connects to each one.

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Audit log | Records who changed what and when, for grades, attendance and permissions. | A, H | Canvas (grade history) | pilot |
| Logged host access | Each time the host opens school data, the log records it. | H | new | pilot |
| File uploads | Stores uploaded files on the server's disk or in S3-compatible storage. | 612, T, A | Canvas, School Pro | pilot |
| Calendar feed | Each person gets a private link that shows their dates in Google Calendar or any calendar app. | all | Canvas | beta |
| OneRoster export | Exports rosters and grades in the OneRoster 1.2 format that other school tools read. | A, H | new | beta |
| Public API | Other programs read and change data through an API, with keys that limit what each can do. | H | Canvas | 1.0 |
| Webhooks | school-os tells other programs when something happens, for example a new enrolment. | H | Canvas | 1.0 |
| Scheduled roster file drop | Sends the OneRoster export to Clever, ClassLink or another tool by SFTP every night, so rostered apps stay up to date. | H | new | beta |
| API description (OpenAPI) | Publishes an OpenAPI file for the public API, so automation tools, agents and other programmers can connect without hand work. | H | new | 1.0 |
| Automation apps | A school-os node for n8n at 1.0; apps for Zapier, Make and Activepieces later. Schools connect other software without new code. | H | new | 1.0 |
| school-os as a sign-in provider | Other tools (for example Zulip or Metabase) let people sign in with their school-os account, through OIDC. | H | new | later |
| OneRoster API | A live OneRoster 1.2 connection for rostering services. | H | new | later |
| LTI 1.3 | Teachers add outside learning tools that sign students in and send grades back to the gradebook as line items. Starts with one tool the school already uses. | T, 612 | Canvas | 1.0 |
| Course and quiz import and export | Moves courses and quizzes in and out in the standard formats (Common Cartridge, QTI). | T, A | Canvas | later |

## Modules

Modules are listed in the order the [roadmap](roadmap.md) proposes to build them. The names come from the module architecture note. The pilot school's own needs added four modules: `hifdh`, `islamic-calendar`, `arabic` and `state-reports`.

| Module | Needs | Stage of first feature |
|---|---|---|
| `courses` | core | pilot |
| `assignments` | `courses`, `gradebook` | pilot |
| `gradebook` | core | pilot |
| `attendance` | core | pilot |
| `messaging` | core | pilot |
| `announcements` | core | pilot |
| `calendar` | core | beta |
| `timetable` | core | beta |
| `islamic-calendar` | `calendar` | beta |
| `hifdh` | `gradebook` | beta |
| `report-cards` | `gradebook` | beta |
| `arabic` | core | beta |
| `google-workspace` | core | beta |
| `billing` | core | 1.0 |
| `admissions` | core | 1.0 |
| `behaviour` | core | 1.0 |
| `health` | core | 1.0 |
| `documents` | core | 1.0 |
| `state-reports` | `attendance`, `report-cards` | 1.0 |
| `lesson-planning` | `courses` | 1.0 |
| `quizzes` | `courses`, `gradebook` | 1.0 |
| `reports` | core | 1.0 |
| `discussions` | `courses` | later |
| `microsoft-365` | core | later |
| `sms-whatsapp` | core | later |
| `zulip` | core | later |
| `projects` | `calendar` | beta or later (not decided) |
| `staff-records` | core | beta |
| `volunteers`, `library`, `cafeteria` | core | later |

### courses

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Class page | Each section has a page with units in order, each holding text, links and files. | T, 612, P | Canvas, Classroom | pilot |
| Text editor | Teachers write formatted text, with Arabic and English in the same text. | T | Canvas | pilot |
| Syllabus | Each course has a syllabus page that parents can read. | T, P | Canvas | beta |
| Copy a course | A teacher copies a course's units into next year's section. | T | Canvas, Classroom | beta |
| K–5 homeroom | Younger students see one homeroom page with a card for each subject. | K5, T | Canvas | beta |
| Meeting link | A class has one video meeting link, for example Google Meet. | T, 612 | Canvas, Classroom | beta |

### assignments

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Create an assignment | The teacher sets instructions, a due date, points and a grade category. | T | Canvas, Classroom | pilot |
| Attachments | The teacher attaches links and files. | T | Canvas, Classroom | pilot |
| Ways to hand in | Students upload a file, type text, send a link, hand in on paper, or nothing. | 612, T | Canvas, Classroom | pilot |
| Grade and comment | The teacher opens each piece of work, gives a score and a comment, and returns it. | T, 612 | Canvas, Classroom | pilot |
| Due soon list | Students see what is due, with missing work first. | 612 | Canvas, Classroom | pilot |
| Parent view of work | Parents see what is due and what is missing for each child. | P | Canvas (Classroom sends emails only) | pilot |
| Different due dates | A due date can differ for one section or one student. | T | Canvas | beta |
| Schedule and reuse | A teacher posts an assignment later, or reuses it in another class. | T | Canvas, Classroom | beta |
| K–5 activity tiles | Younger students see today's activities as large picture tiles with links. | K5 | Canvas | beta |
| Group assignments | A group hands in one piece of work. | T, 612 | Canvas, Classroom (paid) | later |

### gradebook

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Enter each grade once | One grade feeds the class gradebook, the parent view and the report card. | T | new | pilot |
| Weighted categories | Each category, for example tests or homework, counts for a set share of the grade. | T | Canvas, School Pro, Classroom | pilot |
| Grading scale | The school sets its letter grades and their cut-offs. | A | Canvas, School Pro, Classroom (paid) | pilot |
| Grades by quarter | Grades add up separately for each grading period. | T, A | Canvas, School Pro, Classroom (paid) | pilot |
| Missing, late and excused | The teacher marks work missing, late or excused. | T | Canvas, Classroom | pilot |
| Post when ready | The teacher holds grades until they choose to show them. | T | Canvas | pilot |
| Live grades for families | Parents and students in grades 6–12 see grades as soon as they are posted. | P, 612 | Canvas, School Pro | pilot |
| Grade export | The teacher downloads grades as a spreadsheet file. | T, A | Classroom | pilot |
| Final grade override | The teacher sets a final grade that differs from the calculated one. | T | Canvas | beta |
| School-wide grades | The admin sees grades across all classes. | A | School Pro | beta |
| Late and missing rules | The gradebook takes off points for late work and gives a set score for missing work. | T | Canvas | 1.0 |
| Drop lowest scores | A category can drop its lowest scores. | T | Canvas | 1.0 |
| Rubrics | The teacher grades against criteria and levels. | T | Canvas, Classroom | 1.0 |
| How am I doing | A student or parent sees, in charts, their grade over time, each category against its weight, and the work that is missing or late, with what to do next. | P, 612 | new | beta |
| Strengths and weak spots | Rubric scores add up across assignments, so a student, parent or teacher sees which criteria are strong and which need work. | P, 612, T | new | 1.0 |
| Class at a glance | The teacher sees the whole class in charts: grade spread, missing work, which assignments and rubric criteria most students struggled with, and who is falling behind. | T, A | Canvas (paid) | beta |
| Standards-based grading | Work is tagged to standards, and the gradebook shows mastery for each standard. | T, A | Canvas, School Pro, Classroom | later |

### attendance

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Daily attendance | The homeroom teacher marks each student present, absent or late. | T | School Pro | pilot |
| Class attendance | Each teacher marks attendance for their own class. | T | School Pro | pilot |
| Attendance codes | The school sets its own codes, for example excused or tardy. | A | School Pro | pilot |
| Alert to parents | Parents get an alert when their child is marked absent or late. | P | School Pro | pilot |
| Today's absences | The office sees which absences have no reason yet. | A | new | pilot |
| Attendance history | Parents and students see the attendance record. | P, 612 | School Pro | pilot |
| Report an absence | A parent reports an absence ahead of time, and the office sees it. | P, A | new | beta |
| Attendance register | Attendance is the school's legal daily register (Florida s. 1002.42(4)). Every change records who made it and when, a past day changes only with a reason, and the office exports the register at any time. | A | new | pilot |
| Pickup and early dismissal notices | A parent tells the office who picks up a child or that the child leaves early. A proposal; the school may not use it. | P, A | new | later |

### messaging

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Parent and teacher conversations | A parent and a teacher write to each other, one family per conversation. | P, T | Canvas | pilot |
| Office and family conversations | The office writes to a family, one family per conversation. | A, P | School Pro | pilot |
| Office can see | The office can read teacher and parent conversations, so the school has one record of contact. | A | new | pilot |
| Quiet hours | A teacher's message sent late at night reaches the parent in the morning, unless the office marks it urgent. | T, P | new | beta |
| Student and teacher messages | Students in grades 6–12 write to their teacher. | 612, T | Canvas | beta |
| Reply by email | A parent replies to a message from their email. | P | Canvas | beta |
| Translate button | A reader translates a message into their own language. Arabic first. | P, T | new | beta |

Messages are not a chat server. There is no student-to-student chat. Staff chat lives in Zulip (the `zulip` module).

### announcements

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Announcements | Staff post a notice to a class, a grade or the whole school, with an email copy. This replaces a separate mass-email tool. | all | Canvas, School Pro, Classroom | pilot |
| Draft and schedule | Staff save a draft or choose when a notice goes out. | T, A | Classroom | beta |
| Read tracking | The sender sees who has read a notice. | T, A | Classroom (paid) | beta |
| Staff announcements | Notices only staff see, for example the weekly memo. | T, A | new | beta |

### calendar

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| School calendar | One calendar of events, holidays and exams for everyone. | all | Canvas, School Pro | beta |
| Class calendar | Each class shows its due dates and events. | 612, P, T | Canvas, Classroom | beta |
| Printable month | The office prints a monthly calendar. | A | new | beta |
| Test and homework load warning | Warns a teacher when a grade already has a test or major work due that day. | T | new | beta |
| Conference booking | A teacher offers time slots and parents book one. | P, T | Canvas | 1.0 |

### timetable

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Master timetable | The office sets periods, sections, teachers and rooms in one place. | A | School Pro | beta |
| Generated views | Teacher, room, class and student timetables come from the master, so no copy is retyped. | all | new | beta |
| Today's timetable | Students and teachers see today's classes and rooms on their home screen. | 612, T | School Pro | beta |
| Cover list | The office assigns cover for an absent teacher, and the cover teacher sees it. | A, T | new | beta |
| Duty and exam schedules | The office sets duty and exam schedules from the same data. | A, T | new | 1.0 |

### islamic-calendar

Hijri dates and prayer times.

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Hijri dates | The calendar shows the Hijri date next to the Gregorian date. | all | new | beta |
| Prayer times | Shows the daily prayer times for the school's location. | all | new | beta |
| Prayer in the timetable | Dhuhr and Jumu'ah show as slots in the school day. | A, T, 612 | new | beta |
| Ramadan timetable | The office switches to the Ramadan timetable for the month. | A | new | beta |

### hifdh

Qur'an memorisation. The Qur'an text must match a trusted source exactly.

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Session record | The teacher records the surah and ayah range for the new lesson, recent revision and older revision. | T | School Pro | beta |
| Mistake counts | The teacher counts mistakes by type in each session. | T | School Pro | beta |
| Session grade | The teacher gives a grade, and it goes into the gradebook. | T | School Pro | beta |
| Same-day view for families | Parents and students see the session record on the same day. | P, K5, 612 | School Pro | beta |
| Class progress | The admin sees Hifdh progress for each class. | A | new | beta |
| Page markup | The teacher marks mistakes on the Qur'an page during recitation. | T, P, K5, 612 | School Pro | later |

### report-cards

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Report cards | Builds each term's report card from the gradebook, with teacher comments. The quarterly report card also serves as the scholarship progress report (Florida s. 1002.421(1)(k)), and the system records when each family received it. | A, T, P | School Pro | beta |
| School's own layout | The school sets the report card layout, with its logo. | A | School Pro | beta |
| Sign off and publish | The admin checks the report cards and then releases them to parents. | A, P | new | beta |
| Honour roll | Lists the students who meet the school's honour roll rules. | A | new | beta |
| Transcripts | Shows credits, GPA and all past courses for grades 9–12. Each course can carry its Florida course number, level (regular, honours, AP and so on) and credit value. Shows three GPAs: the school's own, unweighted, and Bright Futures-style weighted. | A, 612, P | School Pro | 1.0 |
| Service hours log | Students log volunteer and paid hours and upload the proofs Bright Futures asks for (signatures, reflection, letterhead letter); the office approves each entry. | 612, P, A | new | 1.0 |
| Bright Futures checklist | Tracks each high-school student against the Bright Futures requirements. Award cutoffs are stored as data per graduating class. No connection to the state's site, which needs the school's login. | A, 612, P | new | 1.0 |
| Test scores | Records each student's standardised test scores: the yearly test for scholarship students in grades 3–10, SAT, ACT, CLT and PERT, each with its test date. The file for the August 15 deadline comes later. | A, P, 612 | new | 1.0 |
| Certificates | Prints certificates and other school documents from student records. | A | School Pro | 1.0 |

### arabic

Arabic and right-to-left writing. The core already shows mixed text correctly.

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Right-to-left writing | The editor has right-to-left controls for assignments, comments and messages. | T, 612 | new | beta |
| Arabic on printed documents | Arabic comments print correctly on report cards. | A, T | new | beta |
| Arabic interface | Families use school-os with Arabic menus and labels. More languages follow. | all | new | beta |

### google-workspace

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Directory sync | Creates and closes staff and student accounts from Google Workspace. | A, H | new | beta |
| Drive copy for each student | The teacher picks a Google Doc, and each student gets their own copy to hand in. | T, 612 | Classroom, Canvas | beta |
| Classroom import | Copies classes, rosters, assignments and grades out of Google Classroom once, through the Classroom API (part of the core import above). | T, A | new | pilot |
| Google Calendar push | Puts due dates and events straight into each person's Google Calendar. | all | new | later |
| Google Classroom sync | Keeps assignments and grades in step with Google Classroom, for teachers who keep using it. | T | School Pro | later |

### billing

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Fee schedule | The office sets tuition and fees for each grade. | A | School Pro | 1.0 |
| Family account | Each family has invoices, payments and a statement. | A, P | School Pro | 1.0 |
| Payment plans | A family pays in set parts on set dates. | A, P | School Pro | 1.0 |
| Online payment | Parents pay by card or bank transfer into the school's own payment account. | P | School Pro | 1.0 |
| Scholarship portion | The office records the scholarship share of tuition on the family account. | A | new | 1.0 |
| Payment reminders | Families with an overdue balance get a reminder. | A, P | new | 1.0 |
| Discounts and other fees | Sibling discounts, registration deposits, refunds, late fees, and charges for uniforms and field trips. | A, P | School Pro | 1.0 |
| Program billing | Bills aftercare and summer programs on the same family account. | A, P | new | 1.0 |
| Receipts and year-end statements | Families download receipts and a year-end statement of what they paid, for taxes. | P, A | new | 1.0 |
| Donations on the family record | Records gifts (for example from Zeffy) on the family record, so the office sees who gave. school-os does not process donations. | A | new | 1.0 |
| Money report | Who owes what, what came in this month, and what is expected next month. | A | School Pro | 1.0 |
| Accounting export | Exports payments and invoices to the school's accounting software (QuickBooks, Xero or a CSV). school-os does not keep the books. | A | new | 1.0 |

Not built, by decision ([#32](https://github.com/Today20092/school-os/issues/32)): general accounting, budgets and supplier bills (the accounting software does these), payroll (Paychex, ADP or similar) and donation processing (Zeffy or similar). school-os connects to them.

### admissions

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Online application | Prospective parents apply online. | P, A | School Pro | 1.0 |
| Review queue | The office sees each application and its status. | A | new | 1.0 |
| Accept creates records | Accepting a student creates the family and student records, so nothing is retyped. | A | new | 1.0 |
| Re-enrolment | Current families confirm next year's place each year. | P, A | School Pro | 1.0 |
| Visit booking | Prospective families book a school visit. | P, A | new | later |

### behaviour

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Incident log | Staff log behaviour incidents and accidents in one form. | T, A | School Pro | 1.0 |
| Parent notice | Parents get a notice about an incident with their child. | P | new | 1.0 |
| Follow-up list | The admin sees incidents that still need action. | A | new | 1.0 |
| Positive notes | Teachers record good behaviour too. | T, P | new | later |

### health

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Health record | The office records allergies, conditions and medication. Teachers see only what they need. | A, T | new | 1.0 |
| Vaccination record | The office records vaccinations. | A | new | later |
| Medication and nurse log | Staff log each dose given and each visit to the office for illness. | A | new | later |

### documents

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Document library | One place for policies, handbooks and forms, so there is one copy of each. | all | School Pro | 1.0 |
| Forms to sign | Parents sign field-trip permission slips and other forms online with an e-signature, replacing printed forms. | P, A | new | 1.0 |
| Custom student fields and files | The school adds its own fields and files to student records. | A | School Pro | 1.0 |

### state-reports

Florida and scholarship reports. What each report must contain is in the roles note.

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Annual survey numbers | Counts enrolment by grade, graduates, staff and days in session for the state survey. | A | new | 1.0 |
| Permanent student record | Florida s. 1002.42(3): courses and grades, days present and absent, and enrolment, withdrawal and graduation dates are never deleted by the privacy rules, and the office exports them per student. Not a new screen. | A | new | beta |
| Scholarship numbers | Exports enrolment, fees and attendance for the office to check in the scholarship portal. | A | new | 1.0 |
| Test score report | Exports yearly test scores for scholarship students. | A | new | 1.0 |

### lesson-planning

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Lesson plans | Teachers write weekly lesson plans for each section. | T | School Pro | 1.0 |
| Plan review | The principal reads plans and leaves comments. | A, T | new | 1.0 |
| AI drafting help | Drafts lesson plans, grading feedback and report card comments for the teacher to change. Same rules as agents: off until the school turns it on, school-approved AI vendors only, student data only under a no-training contract, and a teacher reviews everything before a student or parent sees it. | T | School Pro, Classroom | 1.0 |

### quizzes

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Auto-graded quizzes | Multiple choice, true or false, short answer and number questions, marked for the teacher. Scores go to the gradebook. | T, 612 | Canvas, Classroom | 1.0 |
| More question types | Essay questions the teacher marks, matching, and fill in the blank. | T, 612 | Canvas | 1.0 |
| Practice quizzes | Quizzes that do not count toward the grade. | 612 | Canvas | 1.0 |
| Extra time and accommodations | The teacher gives one student extra time, more attempts or a later due date, for example for a 504 plan or an IEP. | T | Canvas | 1.0 |
| Quiz statistics | The teacher sees which questions most students got wrong, next to Class at a glance. | T | Canvas | 1.0 |
| Cheating deterrents | Time limits, shuffled questions and answers, one question at a time, an access code, and a log for the teacher when a student leaves the tab or full screen. | T, 612 | Canvas | 1.0 |
| Question banks | Teachers keep questions and reuse them. | T | Canvas | later |
| Locked mode | Students take the quiz in Safe Exam Browser (free and open source), so they cannot leave it or open other apps. The server checks that the request comes from Safe Exam Browser. Paid proctoring tools come in through LTI instead. | 612 | Canvas, Moodle, Classroom | later |

### reports

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Dashboard | Shows enrolment, attendance and grade numbers for the school. | A | School Pro | 1.0 |
| Custom reports | The admin builds a report from chosen fields. | A | School Pro | later |
| Class analytics | Shows trends for a class over the year, for example missing work over time. The everyday view is "Class at a glance" in the gradebook. | T | Canvas (paid), Classroom (paid) | later |

### discussions

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Class discussions | Students in grades 6–12 discuss a topic in threads, graded or not. | 612, T | Canvas | later |

### microsoft-365

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Microsoft 365 connection | Microsoft sign-in, OneDrive files and Outlook calendar, for schools on Microsoft. | all | Canvas | later |

### sms-whatsapp

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Ordinary text messages | Sends everyday notices by SMS. Emergency texts are in the core (Notifications). | P, A | Canvas, School Pro | later |
| WhatsApp messages | Sends notices through WhatsApp templates. | P, A | new | later |

### zulip

Staff chat stays in Zulip. This module connects the two.

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Shared sign-in | Staff sign in to Zulip with the same Google or OIDC account. | T, A | new | later |
| Staff accounts follow school-os | When staff join or leave, school-os creates or deactivates their Zulip account and department channels through Zulip's API. | A | new | later |
| Bot posts | school-os posts reminders and alerts into Zulip channels. | T, A | new | later |

### projects

A board for staff work, such as events, trips, accreditation and fundraising. The user likes the idea; it is not decided yet.

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Project board | Each project has a stage (Idea, Doing, Waiting on someone, Done), a next step, an owner and a due date. | T, A | new | beta or later |
| Due dates on the calendar | A project's due date shows on the school calendar. | T, A | new | beta or later |
| Stale flag | A project with no change for 14 days is flagged. | T, A | new | beta or later |

### staff-records

| Feature | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| Staff details and contracts | Staff contact details, contracts and documents in one place. | A | School Pro | beta |
| Certifications and background checks | Tracks each staff member's certifications and background checks, with expiry reminders, for accreditation. | A | new | beta |

### Later, smaller modules

| Module | What it does | Roles | Found in | Stage |
|---|---|---|---|---|
| `volunteers` | Parents sign up to volunteer for events. | P, A | School Pro | later |
| `library` | Tracks library books and loans. | 612, A | new | later |
| `cafeteria` | Lunch orders and balances. | P, A | new | later |

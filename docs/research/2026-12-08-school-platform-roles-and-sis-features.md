# What does each role need from the new school platform, and what SIS features must it have that Canvas lacks?

Checked 2026-12-08. Builds on [canvas-lms-features](2026-12-08-canvas-lms-features.md), [google-classroom-capabilities](2026-12-08-google-classroom-capabilities.md), [unified-school-stack](2026-12-07-unified-school-stack.md), [sis-alternatives-to-gibbon](2026-12-07-sis-alternatives-to-gibbon.md), [florida-student-privacy](2026-11-30-florida-student-privacy.md) and [tools-map](../01-tech/tools-map.md). Facts in those files are linked, not repeated. Where this file states what Florida law requires, it is research, not legal advice; an attorney should confirm. Sections 3 and 6 are analysis, not sourced fact.

## Not verified

- **What School Pro does at the pilot school in practice.** The feature list below is School Pro's own marketing page. Which modules the school has switched on, and which staff use, is still unknown (see the questions in [tools-map](../01-tech/tools-map.md#questions-to-ask-staff)). No login was used.
- **School Pro's Hifdh module depth.** Only the three marketing claims (page markup, mistake counting, parent visibility) were read. Data fields, export and juz'/surah structure are unknown.
- **Blackbaud and PowerSchool.** Their SIS product URLs returned 404 through the fetch tool; not read. They are left out of the table. FACTS, Veracross, Sycamore and Alma pages were read.
- **openSIS feature page** is for the hosted (proprietary) openSIS product; which items exist in the free openSIS Classic code was not checked. OpenEduCat and Fedena were not re-read (the earlier note covers them).
- **Step Up For Students handbook year.** The newest school handbook linked from Step Up's handbooks page is the **2024-25** FTC & FES-EO School Handbook. A 2026-27 edition may exist behind the provider login. The quarterly EMA billing and the attendance-verification wording come from that handbook and the 2026 statute.
- **Parent communication preferences.** The only primary survey read is NCES PFI 2023 (what schools send, not what parents prefer). No primary source was found on parents' preferred channel, quiet hours or translation. Vendor surveys (ParentSquare and others) were not read.
- **iOS web push in 2026.** Apple's developer article and WebKit posts confirm web push for Home Screen web apps since iOS 16.4 and Declarative Web Push since iOS 18.4. Nothing newer was read. Delivery reliability on real parents' phones was not tested.
- **Translation and RTL** claims about other products were not checked.

## Answer

**School Pro sets the floor.** It advertises about 30 modules, including a Hifdh module, tuition payments, parent and student mobile apps, SMS, and Google Classroom sync. Canvas has none of the school-office half: admissions, re-enrolment, billing, school-wide attendance registers, report cards and transcripts, discipline, health, timetable, or state and scholarship reporting. Every commercial private-school SIS read (FACTS, Veracross, Sycamore) bundles exactly that office half, and Alma states plainly that Google Classroom is "not the gradebook of record" and does not handle attendance, transcripts, state reporting or family communication.

**Florida adds a small but fixed reporting load.** The annual private school survey asks for enrolment by grade, graduates, staff counts and days in session (s. 1002.42(2)). Scholarship schools must give parents a written progress report every quarter, give the scholarship organisation attendance verification before each payment, enrol students and bill tuition in Step Up's EMA system, and test scholarship students in grades 3–10 each year, reporting scores to parents and to a state university by August 15 (s. 1002.421, s. 1002.395).

**A PWA is enough for v1.** iOS has allowed push notifications for Home Screen web apps since iOS 16.4; the catch is that the parent must first add the app to the Home Screen and tap a button to allow alerts.

**v1 module order (analysis, full table in section 6):**

1. Gradebook + assignments (one grade entry, ends the Classroom-then-School Pro double entry): teachers, students, parents, admin.
2. People, families and roles (roster, family links, Google sign-in, role-based home screens): everyone; host.
3. Attendance (daily + per class, auto-alert to parents, register export): teachers, office, parents.
4. Messages and announcements (class, grade, school; email + push; replaces WhatsApp sprawl): everyone.
5. Calendar and timetable (one master schedule instead of 45 Word copies): everyone.
6. Hifdh tracker (school-specific): Hifdh teachers, students, parents, admin.
7. Report cards, quarterly progress reports, transcripts, honour roll: admin, teachers, parents.
8. Tuition billing and payments (with scholarship split): office, parents.
9. Admissions and re-enrolment: office, prospective and current parents.
10. Behaviour/incidents, health records, state and scholarship reports: office, admin, teachers (limited).

## Sources

School Pro
- https://www.schoolpro.us/ (single-page site, read in a browser 2026-12-08; sections: Features, Mobile App, Hifdh Module, Pricing)

Commercial SIS
- https://www.factsmgt.com/features/student-information-system/
- https://www.factsmgt.com/features/enrollment-management/
- https://www.veracross.com/solutions/academics-student-life/
- https://www.veracross.com/solutions/admissions-enrollment/
- https://sycamoreleaf.com/
- https://www.getalma.com/sis (redirects to Alma's "SIS and Google Classroom Integration Explained" FAQ)

Open-source SIS
- https://gibbonedu.org/features/
- https://www.opensis.com/features

Florida law and scholarships
- https://www.flsenate.gov/Laws/Statutes/2026/1002.42
- https://www.flsenate.gov/Laws/Statutes/2026/1002.421
- https://www.flsenate.gov/Laws/Statutes/2026/1002.395
- https://www.fldoe.org/schools/school-choice/private-schools/annual-survey.stml
- https://www.stepupforstudents.org/handbooks/
- https://go.stepupforstudents.org/hubfs/HANDBOOKS/School%20and%20Provider%20Handbooks/FTC-School-Handbook.pdf (2024-25 FTC & FES-EO School Handbook)

Communication and mobile
- https://nces.ed.gov/pubs2024/2024113.pdf (NCES, Parent and Family Involvement in Education: 2023, First Look)
- https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers
- https://webkit.org/blog/16535/meet-declarative-web-push/

School-specific
- https://www.w3.org/International/questions/qa-html-dir (W3C, structural markup and right-to-left text in HTML)
- https://aladhan.com/prayer-times-api (a public prayer-times API; one option, not evaluated)

## 1. School Pro's feature floor

From https://www.schoolpro.us/, as grouped on that page. The earlier note's list ([unified-school-stack](2026-12-07-unified-school-stack.md#1-school-pro)) matches; these are the page's own group names.

| Group | Modules School Pro lists |
|---|---|
| Academic and grading | Gradebook; custom grading scale; report cards and transcripts ("including certificates and custom-designed documents"); Sage AI lesson planner; standards repository; Google Classroom integration; Hifdh module |
| Attendance and operations | Attendance and absences ("daily and class-level"); attendance auto email ("alerts to parents for tardiness and absence"); incident management ("violations, victim, accidents and behavior"); class scheduler; academic calendar; school documents vault; new school year transition |
| Communication and community | Parent and student app (iOS and Android, push notifications, live gradebook, fee payments); email, SMS and app announcements; web portals for parents and teachers; parent volunteer sign-ups; online registration and re-enrolment |
| Admin, data and finance | Billing and payments ("tuition and fee collection"); statistics and analytics dashboard; custom reports; custom student data and files; roles and permissions; account management (staff, student, parent) |
| Hifdh module | Digital markup of Qur'an pages with standard symbols during recitation; automatic mistake counting and categorisation "for fair algorithmic grading"; students and parents see markups "the moment class ends" |
| Plan | Flat rate, unlimited students, parents and teachers, all modules, Hifdh included, data export/import, priority support; price on request |

**What the new platform must match to replace it:** every row above except the AI lesson planner and standards repository, which are nice-to-have. School Pro does **not** list health records, a medical log, cafeteria, or scholarship (Step Up) reporting.

## 2. SIS features: what private-school SIS products bundle

"Yes" means the vendor's own page names it. Blank means the page read did not mention it (not proof of absence).

| Feature | School Pro | FACTS SIS | Veracross | Sycamore | Gibbon (free) | openSIS (hosted) |
|---|---|---|---|---|---|---|
| Admissions pipeline (inquiry to enrolment) | Registration | Yes | Yes (applications, visits, file review) | Yes | Application Form, priority queue | Yes |
| Re-enrolment | Yes | Yes (campaigns, retention trends) | Yes | | | |
| Tuition billing, payment plans | Yes | Yes (applications link to tuition contracts and payment plans) | Business suite | Sycamore Payments | Finance (fees, invoices, reminders) | Billing and fees dashboards |
| Daily and per-class attendance | Yes | Yes (complex codes, auto family alerts) | Yes | Yes | Yes (pre-set future absences, evacuation report) | Yes (unlimited codes, tardy, excused) |
| Gradebook, grading scales, standards | Yes | Yes (standards-based) | Yes | Yes | Markbook, rubrics | Yes (standards-based) |
| Report cards | Yes | Yes | Yes (and progress reports) | Yes | Reports module (earlier note) | Yes (canned and AI comments) |
| Transcripts, GPA | Yes | Yes (GPA, historical transcripts) | | | No GPA (earlier note) | Graduation requirements, degree audit |
| Honour roll | | | | | | Yes |
| Discipline and behaviour | Incidents | Yes (auto family notifications) | Positive behaviour | | Behaviour (positive and negative) | Yes |
| Health records | | Yes (vaccinations, medication schedules, conditions) | Yes | | Medical forms, Data Updater | Yes (doctor, insurance, critical alerts) |
| Timetable and scheduling | Class scheduler | Yes (block, multi-campus) | Yes | Master scheduler | Timetable | Yes |
| Staff records | Accounts | Yes (HR) | | | Staff | Yes |
| Family portal and app | Yes | Yes (one login "from application to graduation") | Yes | Yes (free app) | Parent access | |
| Messaging (email, SMS) | Email, SMS, app | Yes | Email builder and automation | Batch email, news, teacher chat, SMS and voice via Twilio | Email, SMS, message wall | Email (SMTP or API) |
| LMS link | Google Classroom | | Own LMS | LMS integration | Planner | Moodle, Canvas, Classroom |
| Parent self-update of contact and medical data | | | | | Data Updater (queue for admin approval) | |

Alma's FAQ draws the line the new platform must cover: an SIS syncs rosters and classes to Google Classroom and can take grades back, but Classroom does not "replace the SIS gradebook", "handle attendance", or "manage transcripts, state reporting, or family communication" (https://www.getalma.com/sis). The Canvas note shows Canvas has the same gaps ([canvas-lms-features](2026-12-08-canvas-lms-features.md)).

### Florida reporting the platform should produce

| Duty | What it needs from the data | Source |
|---|---|---|
| Annual private school survey (online form, then notarised) | Enrolment by grade or special group, number of graduates, instructional and administrative staff counts, days in session, administrators' names | s. 1002.42(2)(a)–(b); https://www.fldoe.org/schools/school-choice/private-schools/annual-survey.stml |
| Permanent student record (kept; transferred if the school closes) | Full name, birthdate, place of birth, race, sex, last address, parents' names, last school, days present and absent, date enrolled and withdrawn, courses taken and achievement, graduation date. "Temporary" information includes health, test scores and honours. | s. 1002.42(3) |
| Attendance register | See s. 1003.23(2), cited in [unified-school-stack](2026-12-07-unified-school-stack.md) | — |
| Scholarship school: quarterly progress report | "a written explanation of the student's progress on a quarterly basis" to each scholarship student's parent | s. 1002.421(1)(k) |
| Scholarship school: documentation before payment | fee schedules and "attendance verification as required by the department or scholarship-funding organization, prior to scholarship payment" | s. 1002.421(1)(d); s. 1002.395 (school obligations (b): no quarterly payment if the deadline is missed) |
| Scholarship school: annual test | Grades 3–10 take a state-approved norm-referenced test or the statewide test; scores go to parents, and all participants' scores to a state university by August 15 | s. 1002.395 (school obligations (c)1); FTC handbook "Annual Assessment Requirements" |
| Step Up EMA | Enter maximum tuition and eligible fees per grade; enrol each full-time scholarship student; school and parent certify the agreed rate; Step Up bills the student's account quarterly; the same published tuition applies to scholarship and private-pay students; unenrol promptly on withdrawal | 2024-25 FTC & FES-EO School Handbook, "Adding Tuition & Fees In EMA", "Direct Billing In EMA", "Students Transferring Schools" |

EMA has no public API that I found, so v1 should export the numbers (enrolments, fee schedule per student, attendance) for the office to enter or check in EMA, not integrate.

## 3. What each role needs (analysis)

Grounded in sections 1–2 and the tools map. "Home screen" is the one thing that should be loudest, then the rest in order. The pilot school's grade range is in `02-website/src/data/site.ts`; Hifdh is one of the school's programmes (`02-website/src/data/programs.ts`).

### Parents

| | |
|---|---|
| Daily | Was my child marked absent or late? Any message from a teacher or the school? What homework is due tomorrow? |
| Weekly | New grades and missing work; Hifdh progress (what was recited, mistakes, next lesson); upcoming events and forms to sign |
| Termly | Report card and quarterly progress report; tuition balance and next payment; re-enrolment; conferences; test scores for scholarship students |
| Home screen | **What needs my attention now**, per child: unread messages, today's attendance, overdue or low grades, money due. Then this week's calendar. One switcher for siblings. |
| Needs | Messages, attendance (read), grades and assignments (read), Hifdh (read), report cards, calendar, billing and payments, forms and re-enrolment, contact and medical self-update |
| Never needs | Lesson planner, markbook editing, timetable editing, discipline entry, other families' data, admin reports |

### Students K–5

| | |
|---|---|
| Daily | Mostly none on a device; teachers and parents act for them. Open a link or activity the teacher set (MindPlay, IXL). |
| Weekly | Hifdh: hear or see today's portion and the teacher's marks (with a parent) |
| Home screen | Big picture tiles: **today's activities**, the Hifdh portion. No grades list, no messaging. |
| Needs | Assignments (simple view), links to approved tools, Hifdh (read) |
| Never needs | Messaging to other students, billing, report cards (parents get them), calendar beyond today |

### Students 6–12

| | |
|---|---|
| Daily | What is due today and tomorrow; submit work; today's timetable and room |
| Weekly | Grades and missing work; Hifdh progress; club and sports schedule |
| Termly | Report card; for high school, transcript, credits and GPA; standardised testing dates |
| Home screen | **Due soon** (with missing work first), then today's timetable, then new grades and announcements |
| Needs | Assignments and submissions, gradebook (own), timetable, calendar, announcements, class messages with the teacher, Hifdh (own), transcript (9–12) |
| Never needs | Billing, other students' data, discipline records beyond their own notices |

Student-to-student chat is a safety and COPPA question for under-13s ([florida-student-privacy](2026-11-30-florida-student-privacy.md)); leave it out of v1.

### Teachers

| | |
|---|---|
| Daily | Take attendance (first period or homeroom, plus per class); post and mark work; enter grades **once**; answer parent messages; log a behaviour note |
| Weekly | Lesson plans; Hifdh teachers record each student's recitation and mistakes; check missing work; message a class's parents |
| Termly | Report card grades and comments; quarterly progress for scholarship students; conferences; transcripts input for high school |
| Home screen | **Today's classes in order**, each with "take attendance" and "to mark" counts. Then unread parent messages. Then this week's cover and duty list. |
| Needs | Attendance, gradebook + assignments, lesson planner, class messages, behaviour notes, Hifdh recorder (Hifdh staff only), calendar and timetable, report card entry |
| Never needs | Billing, admissions pipeline, other teachers' gradebooks, system settings |

### Admins and office

| | |
|---|---|
| Daily | Who is absent and did their parents call; late arrivals; incoming messages and phone follow-up; payments received; visitor and admissions enquiries; cover for absent teachers |
| Weekly | Staff memo and announcements; overdue balances; incident follow-up; timetable changes |
| Termly | Report card run and sign-off; honour roll; quarterly scholarship progress and attendance verification; Step Up EMA billing check; re-enrolment campaign; annual survey (yearly); test score report (by August 15) |
| Home screen | **Exceptions today**: unexplained absences, unanswered parent messages, failed or overdue payments, incidents awaiting follow-up, admissions waiting for a decision. Each opens the record it belongs to. |
| Needs | Everything, with editing; reports and exports; roles and permissions |
| Never needs | A teacher-style course view as the default |

### The platform host (the tech owner)

| | |
|---|---|
| Daily | Nothing, if healthy. Alerts only when backups, email delivery, push delivery or sign-in fail. |
| Weekly | Updates; check the audit log of permission changes |
| Termly / yearly | New school year rollover (classes, promotion, archiving); import or export; restore test |
| Home screen | **System health**: last backup, failed jobs, email/push delivery rate, disk. |
| Needs | Roles and module switches, imports and exports, audit log, backups, integrations (Google sign-in, Classroom sync if kept) |
| Never needs | Student records in day-to-day work (keep host access to data rare and logged) |

### School-specific modules commercial products ignore

| Module | What it needs | Who |
|---|---|---|
| **Hifdh tracker** | Per student: current surah and ayah range (new lesson, recent revision, older revision), each session's mistakes by type, teacher grade, parent view the same day. School Pro is the only product found with markup on a Qur'an page; matching that is a large build, so v1 could start with structured entries (range + mistake counts + note) and add page markup later. Qur'an text must be verified byte-for-byte against the local Qur'an JSON. | Hifdh teachers record; students and parents read; admin sees progress by class |
| **Prayer schedule** | Daily prayer times shown with the timetable (Dhuhr in the school day), Jumu'ah, and Ramadan timetable changes. Times from a calculation library or an API such as Aladhan (not evaluated). | Everyone reads; admin sets the school's prayer slots |
| **Hijri dates** | The school already prints a monthly calendar with Hijri dates ([tools-map](../01-tech/tools-map.md)); the calendar should show both. | Everyone |
| **Arabic RTL content** | Arabic and Qur'an classes need right-to-left text in assignments, messages and report card comments. Set `dir` on the element that holds the text, not the whole page (W3C guidance). Mixed Arabic and English in one comment is common. | Arabic, Qur'an and Islamic studies teachers; their students |

## 4. Communication

**What schools send now (NCES PFI 2023, national, K–12):** school-wide newsletters, memos, e-mails or notices were reported for 90% of students; e-mails or notes specifically about the student for 66%; phone calls about the student for 41%. 55% of students had parents "very satisfied" with "the school staff's interaction with parents", lower than satisfaction with teachers (62%) or the school overall (63%) (https://nces.ed.gov/pubs2024/2024113.pdf, Selected Findings and table A-1). This says one in three families gets no individual note about their child, and staff–parent interaction is the weakest satisfaction score. It does not say which channel parents prefer.

**What the products offer:** School Pro: email, SMS and app announcements, automatic attendance emails. Sycamore: batch email, news, "instant teacher support chat", SMS and voice through Twilio. Gibbon: email, SMS and a message wall to groups drawn from classes, form groups or activities. FACTS: automatic attendance and behaviour notifications to families.

**Recommendation for v1 (analysis):**

- **Two kinds of message, kept apart.** Announcements (one-way, school, grade or class, may need "read" tracking) and conversations (parent ↔ teacher, one family per thread, office can see). Group conversations among parents stay on WhatsApp; the platform should not try to replace parent social groups.
- **Channels:** in-app inbox is the record. Push (PWA) and email copy each message. SMS only for urgent school-wide alerts (closures), because it costs per message. WhatsApp: the school's public WhatsApp number stays for contact; the WhatsApp Business API was not researched here.
- **Quiet hours:** teacher-to-parent messages sent after a set hour are delivered in the morning unless marked urgent by the office; teachers see "will be delivered at 7:00". Not sourced; a design choice to test with staff.
- **Translation:** offer a "translate" button on messages (Arabic and other home languages) rather than auto-translating everything. Which families need it is unknown; ask the office.

## 5. Mobile: native app or PWA?

- Apple: "Add web push to Home Screen web apps in iOS 16.4 or later". No Apple Developer Program membership is needed to send web push. Permission must be requested from a user gesture, and Safari "doesn't support invisible push notifications" — every push must show a notification or Safari revokes permission (https://developer.apple.com/documentation/usernotifications/sending-web-push-notifications-in-web-apps-and-browsers).
- WebKit: a Home Screen web app gets notifications on the Lock Screen and in Notification Centre, respects Focus modes, and supports the Badging API for a count on the icon (https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).
- Declarative Web Push, which sends notifications without running a service worker and is more reliable, works on iOS and iPadOS 18.4 (https://webkit.org/blog/16535/meet-declarative-web-push/, 2025-03-27).
- Android and desktop Chrome support web push without installing.

**Analysis:** a PWA covers what parents do (read, reply, pay, get alerts). The cost is one onboarding step on iPhone: open the site in Safari, Share, "Add to Home Screen", then tap "Turn on alerts". Plan a one-page printed guide with a QR code at enrolment, and fall back to email for parents who never install. A native app (or a PWA wrapper in the stores) becomes worth it only if many parents fail that step; measure the share of parents with push enabled after the first month.

## 6. v1 module list (analysis)

Ordered by which module removes the most daily pain at the pilot school first. Pain sources: grade double entry (tools map, Classroom row), attendance split between School Pro and Word files, messages split between email and WhatsApp, 45 hand-retyped schedules.

| # | Module | Pain it removes | Roles that see it | Replaces |
|---|---|---|---|---|
| 1 | **Assignments + gradebook** (one grade entry; categories and weights; standards optional) | Teachers enter grades twice | Teachers (edit); students 6–12, parents (read); admin | Classroom + School Pro gradebook |
| 2 | **People, families, roles and sign-in** (Google sign-in, family links, sibling switcher, module switches per role) | Separate logins; every other module depends on it | Everyone; host manages | School Pro accounts |
| 3 | **Attendance** (daily + per class, codes, auto alert to parents, register and scholarship verification export) | Two attendance records; office phoning parents | Teachers (take), office (manage), parents (read, report absence) | School Pro attendance + Word sheets |
| 4 | **Messages and announcements** (inbox, push, email; class, grade and school audiences; quiet hours) | Missed emails, WhatsApp sprawl, no single record of parent contact | Everyone | School Pro group email, much of WhatsApp for school notices |
| 5 | **Calendar and timetable** (master timetable, teacher and room views, cover list, Hijri dates, prayer times) | 45 Word schedules that disagree | Everyone (read); office (edit) | Excel master + Word copies |
| 6 | **Hifdh tracker** (school-specific) | Hifdh progress invisible to parents unless School Pro module is used | Hifdh teachers, students, parents, admin | School Pro Hifdh module |
| 7 | **Report cards, quarterly progress, transcripts, honour roll** | Termly compile work; scholarship quarterly report duty | Admin (run), teachers (comments), parents, students 9–12 (transcript) | School Pro report cards, Excel honour roll |
| 8 | **Tuition billing and payments** (plans, scholarship portion, online payment via a payment processor, statements) | Payment chasing; EMA reconciliation | Office, parents | School Pro billing |
| 9 | **Admissions and re-enrolment** (online form, review queue, accept creates the family; yearly re-enrolment) | Paper and School Pro form; data retyped at acceptance | Office, prospective and current parents | School Pro registration form |
| 10 | **Behaviour, health, documents and compliance reports** (incidents with parent notice; allergies and medication; annual survey numbers; test score export) | ~12 copies of the incident form; paper health records | Office, admin; teachers (log only); parents (own child notices) | Word forms, paper |

Later, not v1: lesson planner (teachers may keep Drive), AI lesson planning, standards repository, cafeteria, volunteer sign-ups, library, Hifdh page markup, native apps.

**Build order note:** modules 1–4 need module 2's data model first, and module 1 is the one that only works if teachers stop using Classroom for grades. Keep Google Classroom sync out of v1 unless teachers refuse to move; the [Classroom note](2026-12-08-google-classroom-capabilities.md) covers the API route.

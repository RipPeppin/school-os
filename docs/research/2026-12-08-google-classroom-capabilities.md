# What can Google Classroom do, and can it feed grades to School Pro?

Checked 2026-12-08. Purpose: decide whether to build one custom school app or keep Google Classroom and connect it to School Pro, so teachers stop entering grades twice. Builds on [2026-12-07-unified-school-stack.md](2026-12-07-unified-school-stack.md) (School Pro's features, vendor and export), [2026-12-07-sis-alternatives-to-gibbon.md](2026-12-07-sis-alternatives-to-gibbon.md) (other student systems) and [2026-12-08-canvas-lms-features.md](2026-12-08-canvas-lms-features.md) (what a full course platform does). Facts in those files are linked, not repeated. What the school uses today is in [tools-map.md](../01-tech/tools-map.md).

Help Center pages were read with `oc` (no browser needed). School Pro's site needs JavaScript, so I read the text in its JavaScript bundle (`https://www.schoolpro.us/assets/index-DbxzqYXH.js`), the same way the unified-stack note did.

## Not verified

- **How School Pro's "Google Classroom Integration" works.** Its site says "Two-way sync for grades and assignments" and "Seamless sync with the world's favorite LMS". There are no public docs, no API docs (`app.schoolpro.us/api` and `/swagger` return 404), and no word on what syncs, in which direction, or whether it costs extra. **Ask 2Kubes for a demo.** This is the most important open question in this note.
- **Which Google Workspace edition the pilot school has.** I assume Education Fundamentals (free). Check in the Admin console (Billing > Subscriptions).
- **Education Standard price and whether new customers can still buy Education Standard or the Teaching and Learning add-on.** The compare-editions page now shows only Fundamentals and Education Plus. The pricing article still lists a Teaching and Learning add-on price, and the add-on article still describes it. Neither gives an Education Standard price. Ask a Google for Education reseller.
- **Guardian preview links: Education Standard or Plus only?** One Help article says "Edu Standard and Plus SKUs"; the same article and the FAQ also say "Edu Plus SKUs only"; the 2024 announcement says Education Plus. Treat it as Education Plus until a reseller confirms.
- **Whether the Teaching and Learning add-on is enough for SIS grade export when only teachers have it.** The Help article says every teacher needs Education Plus or a Teaching and Learning license. It does not matter here, since School Pro is not a supported SIS.
- **API write limits beyond coursework and submissions.** The rule "only the project that created it can modify it" is documented for `CourseWork` and `StudentSubmissions`. I did not check the same rule for announcements or materials.
- **Gemini in Classroom for students under 18.** Teacher tools need users verified as teachers and 18 or older. Student access depends on admin settings; I did not check age rules for K–12 students in detail.
- **Classroom features not listed here.** I read the Help articles linked below, not every Classroom article.

## Answer

**Classroom is a free, solid assignment and class-feed tool.** It covers classes, a Stream for announcements, Classwork topics, four post types (assignment, quiz assignment, question, material), Google Forms quizzes with grade import, rubrics, a per-class gradebook with total-points or weighted-category grading, grading periods (paid), CSV and Sheets grade download, a shared Google Calendar per class, Meet links, co-teachers, archive, copy class and reuse post, mobile apps with limited offline use, and Gemini AI tools in every edition.

**It is not a school information system.** It has no parent logins, no report cards, no transcripts, no daily attendance, no school-wide gradebook, no parent–teacher messaging inside the app, no lesson planner (only Gemini drafts), no school-wide calendar, no admissions and no billing. Google's FAQ says guardians "can't access Classroom directly"; they get daily or weekly email summaries without grades.

**Classroom's built-in SIS grade export does not work with School Pro.** Google supports only OneRoster partners: Infinite Campus, Skyward (SMS 2.0 and Qmlativ), Follett Aspen, PowerSchool SIS, STLink, Blackbaud, Wazzle Gradebook and Compass Education. It also needs Education Plus or the Teaching and Learning license for every teacher. **School Pro advertises its own Classroom sync** ("two-way sync for grades and assignments"), which nobody at the school has tested yet.

**A small sync tool is technically realistic.** The Classroom API lets a tool read courses, rosters, coursework, submissions and grades (draft and returned), grade categories, grading periods, rubrics, topics, announcements and guardians, on free Fundamentals. It can write grades only on coursework it created itself. Quotas (3,000 queries a minute per client) are far above what a small school needs. The blocker is on the School Pro side: it has no public API, so a sync tool would need School Pro's own sync, an import file School Pro accepts, or the vendor's help.

## Sources

Google Classroom Help (all `https://support.google.com/edu/classroom/answer/` + ID, `?hl=en`)
- 6020279 About Classroom; 6020273 create a class; 6020270 post announcements; 9093681 topics; 6020265 create an assignment; 9095575 create a quiz assignment; 6020293 create a question; 9123621 add materials; 6272593 reuse a post; 9093680 copy a class; 6149813 archive or delete a class; 6190760 add a co-teacher; 7300976 limits
- 9184995 set up grading; 6020294 grade and return (grading scales, Sheets/CSV download); 13138449 grading periods; 9194393 grade categories; 9335069 rubrics; 9335428 grade with a rubric; 9335816 originality reports; 13455950 practice sets; 13457851 grade practice sets; 17074065 learning goals; 17073569 local learning standards; 14221316 Classroom analytics; 18117192 Classroom insights; 15263790 student groups; 14199523 Classroom Resources
- 6386354 about guardian email summaries; 6388136 guardian summaries (for guardians); 6388126 set up guardian summaries; 7126518 guardian FAQ; 6025210 email students, co-teachers or guardians
- 7184151 calendars for teachers; 6272985 calendars for students
- 9776888 Meet in Classroom; 10090454 Meet attendance tracking; 12234529 add-ons; 6118412 Classroom app; 11015503 offline use
- 15410566 Gemini in Classroom; 16534159 Gemini Notebook and Gems; 18866217 Guided Learning
- 9356369 export grades to your SIS (teachers); 9356588 connect Classroom to your SIS (admins, partner list and status table)

Google editions and pricing
- https://edu.google.com/intl/ALL_us/workspace-for-education/editions/compare-editions/
- https://knowledge.workspace.google.com/admin/getting-started/editions/google-workspace-for-education-pricing-and-licensing
- https://knowledge.workspace.google.com/admin/getting-started/editions/teaching-and-learning-add-on

Google Workspace Updates blog
- https://workspaceupdates.googleblog.com/2024/07/google-classroom-now-integrated-with-powerschool.html
- https://workspaceupdates.googleblog.com/2024/07/enable-guardians-to-preview-assigned-classwork-google-calendar.html
- https://workspaceupdates.googleblog.com/2026/05/keep-track-of-student-progress-with-learning-standards-and-skills-in-Google-Classroom.html
- https://workspaceupdates.googleblog.com/2026/06/updates-to-gemini-in-google-classroom.html
- https://workspaceupdates.googleblog.com/2026/12/view-student-information-system-assignment-grades-in-Google-Classroom-analytics.html

Classroom API (all `https://developers.google.com/workspace/classroom/` + path)
- `guides/get-started`; `reference/rest`; `guides/key-concepts/api-structure`; `guides/key-concepts/grades`; `guides/key-concepts/user-eligibility`
- `guides/manage-coursework`; `guides/classroom-api/manage-grades`; `guides/manage-guardians`; `grading-periods/manage-grading-periods`; `rubrics/limitations`; `best-practices/push-notifications`; `limits`
- `sis-integrations/validate-your-SIS` (OneRoster partner requirements; last updated 2026-10-26)

School Pro
- https://www.schoolpro.us/ (feature list in its JavaScript bundle)
- https://app.schoolpro.us/api and https://app.schoolpro.us/swagger (both 404 on 2026-12-08)

## 1. Classroom feature inventory

| Feature | What it does | Edition | Source |
|---|---|---|---|
| Classes | Teacher creates a class; students join by code, link or email invite. Up to 1,000 members and 50 teachers per class; 200 topics per class. On Fundamentals, email invites only work inside the school's domain or trusted domains. | All | 6020273, 7300976 |
| Stream / announcements | Post, schedule or draft announcements, to one class or up to 20 at once. Recording audio, video or screencast (5 min) in a post, pinned Stream links and engagement tracking are paid. | All (extras paid) | 6020270 |
| Classwork topics | Group posts under topics; reorder to follow the curriculum. Students only see topics with published posts. | All | 9093681 |
| Assignment | Attach Drive files (each student can get a copy), links, YouTube, practice sets, add-ons; due date; grade category; rubric; learning goals. | All | 6020265 |
| Quiz assignment | Assignment with a Google Forms quiz; Forms auto-grades and grades import into Classroom. Locked mode works on school-managed Chromebooks. | All | 9095575 |
| Question | Short-answer or multiple-choice question; can be graded. | All | 6020293 |
| Material | Resource post with no submission. Checking who opened Drive attachments is Education Plus. | All (tracking Plus) | 9123621 |
| Practice sets | Interactive auto-graded practice with hints and insights. | Plus or Teaching and Learning | 13455950 |
| Rubrics | Up to 50 criteria × 10 levels, scored or unscored; reusable; Gemini can draft one. | All | 9335069, `rubrics/limitations` |
| Originality reports | Plagiarism check. 5 assignments per class on Fundamentals; unlimited with peer comparison on paid tiers. | All (limit) | 9335816, TLA article |
| Grading systems | No overall grade, total points, or weighted by category. Grades are calculated for the life of the class; a new term needs a new (copied) class unless you use grading periods. | All | 9184995 |
| Grading scales | Letter or proficiency scales instead of points. | Plus or Teaching and Learning | 6020294 |
| Grading periods | Date ranges that bucket coursework and give an overall grade per period. | Plus or Teaching and Learning | 13138449 |
| Gradebook view | "Grades" page per class: enter grades, missing/excused/complete, default draft score for missing work, bulk "Grade all". Grades sync between the grading tool, Grades page and Student work page. | All | 6020294 |
| Grade export | Copy all grades to Google Sheets, or download one assignment or all grades as CSV. SIS export is separate (section 4). | All | 6020294 |
| Guardian email summaries | Daily or weekly email: missing work, upcoming work, class activity. **No grades.** Guardians don't need a Google Account; up to 20 guardians per student. Admin must turn it on. | All | 6386354, 7126518, 7300976 |
| Guardian preview links | Read-only links from the summary to the student's Classwork page (titles, details, attachments, due dates). No grades, submissions or class communication. | Education Plus (see Not verified) | 6386354, 2024 blog |
| Email from Classroom | Teacher can email students, co-teachers or guardians through Gmail (one class at a time, up to 100 recipients). This is ordinary email, not in-app messaging. | All | 6025210 |
| To-do / to-review | Student to-do and teacher to-review pages. | All | compare-editions |
| Calendar | Each class gets a Classroom calendar (due dates only, computer only) and a shared Google Calendar (due dates and class events). Items added in Google Calendar don't show in the Classroom calendar. Items assigned to individual students appear only in the Classroom calendar. Admin can turn Calendar off. | All | 7184151, 6272985 |
| Meet | One class Meet link that only teachers can create, show, hide or reset. Meet attendance reports, polls and live streaming are Plus or Teaching and Learning. | All (extras paid) | 9776888, 10090454 |
| Add-ons | Third-party tools inside assignments and posts. | Plus or Teaching and Learning | 12234529 |
| Gemini in Classroom | Gemini tab: outline lesson plans, generate quizzes, rubrics, images, slides, audio lessons, re-level text, vocabulary lists; Gemini Notebook and Gems assigned to students; Guided Learning. Teacher tools need verified teachers aged 18+. | All editions (some extras need Google AI Pro for Education) | 15410566, 16534159, 18866217, 2026-06 blog, compare-editions |
| Learning goals | Tag coursework and rubrics with state standards (from 1EdTech CASE via Satchel) or Google "skills"; students and guardians see the tags; performance analytics. Available in the US. | All (per blog) | 17074065, 17073569, 2026-05 blog |
| Analytics and insights | Class, student and assignment analytics. | Plus or Teaching and Learning (Gemini Notebook and Guided Learning insights on all) | 14221316, 18117192 |
| Student groups | Create groups and assign work to them. | Creating groups needs a premium licence | 15263790 |
| Co-teachers | Same rights as the primary teacher, except they can't delete the class, remove the primary teacher or mute another teacher. | All | 6190760 |
| Archive | Archived class keeps materials, work and posts, read-only, for everyone in it. Only the primary teacher can delete. | All | 6149813 |
| Reuse and copy | Reuse an announcement, assignment or question in any class (rubrics copy). Copy a class: title, topics, classwork and grading system copy; announcements don't. Shareable class templates are listed as a premium leader tool. | All (templates paid) | 6272593, 9093680, compare-editions |
| Mobile and offline | Android and iOS apps; Chromebooks use the web. Offline on mobile: students can read announcements and assignments and edit downloaded attachments. Some teacher tasks (grading setup, grade categories) are web only; guardian invites are web or Android only. | All | 6118412, 11015503, 9184995, 7126518 |

## 2. Editions and prices

Google's published list prices (pricing article, "current model"):

| Edition | Price (USD, suggested MSRP) | Classroom extras over Fundamentals |
|---|---|---|
| Education Fundamentals | No cost for qualifying institutions | Everything not marked paid in section 1 |
| Education Standard | Price not published on the pages read | Security and admin features; per the Teaching and Learning comparison table, no Classroom extras over Fundamentals |
| Teaching and Learning add-on | $60 per user per year, or $6 per user per month (flexible). Previously $48. | Practice sets, add-ons, unlimited originality reports, grading periods and scales, analytics, Meet attendance reports, SIS integration, 100 GB extra storage per licence |
| Education Plus | $6 per user per year. Previously $5. | All Teaching and Learning features plus guardian preview links, engagement tracking, advanced security |
| Google AI Pro for Education (add-on to any edition) | $20 per user per month (one-year commitment) or $24 monthly; $15 with the Education Plus discount | More Gemini features and limits |

Licensing rules that matter for a small school (pricing article):
- Education Standard and Plus must cover **every active user**: total student enrolment plus active staff with Fundamentals licences. **Minimum order is 50 licences.** The old "1 free staff licence per 4 student licences" is gone.
- So Education Plus for a school with fewer than 50 users costs at least **50 × $6 = $300 a year** at list price. Above 50, it is (students + staff) × $6.
- The compare-editions page now shows only Fundamentals and Education Plus as editions (see Not verified about Standard and the Teaching and Learning add-on).

## 3. What Classroom does not do

| Need | In Classroom? | Evidence |
|---|---|---|
| Parent logins | **No.** Guardian FAQ: "Can I sign in to my student's classroom? No. Guardians can't access Classroom directly due to privacy laws." Guardians get email summaries; on Education Plus, read-only preview links to the Classwork page. They can't see the Stream, People or Grades pages. | 7126518, 6386354 |
| Grades for parents | **No.** "Email summaries and preview capabilities within Classroom do not include grades. For grades, ask your student or contact the teacher." | 6388136 |
| Report cards, transcripts | No. Nothing in the Help Center or the API; grades stay per class. | 9184995, `reference/rest` |
| Daily attendance | No. The only attendance feature is Meet's video-call attendance report (paid). The API has no attendance resource. | 10090454, `reference/rest` |
| School-wide gradebook | No. Each class has its own gradebook; analytics for leaders are per class ("Visit a class", paid). | 6020294, compare-editions |
| Standards-based grading | Partly. Learning goals tag work with standards and show performance analytics, and grading scales allow proficiency levels (paid). There is no standards-based report card. | 17074065, 6020294 |
| Parent–teacher messaging | No in-app messaging. Teachers can send Gmail from Classroom to guardians; guardians reply by email. | 6025210 |
| Lesson planning | No planner. Gemini can draft lesson plans; there is nowhere to store a weekly plan except posts and Drive. | 15410566 |
| School-wide calendar | No. Each class has its own calendar; a school calendar would live in Google Calendar outside Classroom. | 7184151 |
| Enrolment, admissions, billing | No. None in Classroom or its API. | `reference/rest` |

## 4. SIS grade sync

**How Classroom's own export works** (9356369, 9356588, `sis-integrations/validate-your-SIS`):
- An admin connects Classroom to the SIS at `classroom.google.com/admin` with a OneRoster host URL, key and secret from the SIS vendor.
- The primary teacher links each class to the SIS class once, then clicks **Grades > SIS export**. Only returned grades and work marked missing or excused export; draft grades don't. Work needs a due date inside the current SIS grading period. Classroom grade categories don't transfer.
- Deleting an assignment in Classroom does not delete it in the SIS. Unlinking and relinking makes duplicates.
- Since 9 July 2024, **every teacher needs Education Plus or the Teaching and Learning licence** to use it.
- Supported SIS (Help Center status table, December 2026): Infinite Campus (Campus Learning licence), Skyward SMS 2.0 (LMS API licence), Skyward Qmlativ (OneRoster API licence), Follett Aspen 6.2+, PowerSchool SIS (24.5.1.0+ recommended), STLink, Blackbaud, Wazzle Gradebook, Compass Education. Infinite Campus and Skyward Qmlativ also send SIS grades back into Classroom analytics (December 2026 blog).
- A new SIS must pass Google's OneRoster 1.2 conformance tests and be accepted by Google; passing doesn't guarantee a partnership.

**School Pro is not on Google's list.** So Classroom's "SIS export" button cannot send grades to School Pro.

**School Pro's own claim.** Its feature list has "Google Classroom Integration: Seamless sync with the world's favorite LMS", and a feature card elsewhere on the page says "Two-way sync for grades and assignments". School Pro is not a Google SIS partner, so this must be School Pro's own connection, probably through the Classroom API. Not verified: what syncs, which direction, which Workspace edition it needs, and whether the school's plan includes it. See [unified-school-stack](2026-12-07-unified-school-stack.md) section 1 for School Pro's other features (gradebook, report cards, transcripts, parent app).

## 5. Classroom API

What a custom tool could do (`reference/rest`, guides):

| Resource | Read | Write | Notes |
|---|---|---|---|
| Courses, aliases | Yes | Yes | `gradebookSettings` gives calculation type, display settings and grade categories with weights |
| Teachers, students, invitations | Yes | Yes | |
| CourseWork (assignments, quizzes, questions) | Yes | Create; modify only its own | Created only on behalf of a teacher of the course |
| StudentSubmissions (grades) | Yes: `draftGrade`, `assignedGrade`, late flag, history | Only for coursework this Cloud project created | "Student submissions may only be modified by the Developer Console project that created the corresponding CourseWork" |
| Rubrics | Yes, including rubric grades | Create/modify needs a licensed user; rubric grades are read-only | |
| Grading periods | Read: any teacher or admin | Modify: Education Plus course owner and requester | |
| Topics, announcements, materials, posts | Yes | Yes | Own-project rule not checked for these |
| Student groups, learning goals | Yes | Yes | |
| Guardians, guardian invitations | Yes | Invite and remove | Guardian must accept by email |
| Push notifications | Roster changes (domain or course) and coursework/submission changes (course) via Cloud Pub/Sub; registrations last a week and must be renewed | | |

Limits and gaps:
- Quotas: 4,000,000 queries a day and 3,000 a minute per client; 1,200 a minute per user (`limits`).
- **The API does not return the calculated overall grade.** A tool must recompute it from submissions and category weights, including Classroom's weight normalisation when a category is empty (`guides/key-concepts/grades`).
- **Missing, excused and complete are not distinctly identifiable in the API** (`guides/key-concepts/grades`). The built-in SIS export does handle them, so a custom tool would be less exact here.
- Requests run as a user (teacher OAuth) or through domain-wide delegation set by an admin.

**What this means for a glue tool.** Reading every class's grades from Classroom works on free Fundamentals, with a teacher's or admin's consent. The tool cannot write grades back into teacher-made assignments, but a one-way Classroom → School Pro sync doesn't need to. The hard part is writing into School Pro, which has no public API.

## 6. Analysis: three options

This section is analysis, not sourced fact. Effort figures are rough judgements.

| | A. Classroom + School Pro + small sync tool | B. Classroom with a paid edition | C. Full custom app |
|---|---|---|---|
| What it is | Keep both. First test School Pro's own Classroom sync. If it doesn't work, build a tool that reads returned grades through the Classroom API and puts them into School Pro (import file, vendor API, or browser automation). | Buy Education Plus (≥ $300/year, ~$6 per user) or the Teaching and Learning add-on, for practice sets, grading periods and scales, add-ons, analytics, guardian preview links. | One app for parents, students and teachers: messaging, calendar, quizzes, grading, lesson planning, possibly replacing School Pro. |
| Solves double grade entry? | Yes, if School Pro's sync works or School Pro accepts imports. | **No.** SIS export still doesn't support School Pro. | Yes, if it replaces both or owns the gradebook. |
| Parent access to grades | Through School Pro's parent app (per School Pro's site). | No; previews show work, not grades. | Yes, if built. |
| What stays scattered | Two logins for teachers (Classroom, School Pro); messages to parents (School Pro, email, WhatsApp); attendance split with Word/Excel files (tools-map). | Same as today, plus a paid licence. | Google Workspace stays (email, Drive). Whatever the app doesn't build yet (Hifdh, billing, transcripts) stays in School Pro or elsewhere. |
| Build effort | Small if School Pro's sync works (setup only). If a tool is needed: a few weeks for the Classroom side; School Pro side unknown until 2Kubes says how data can get in. | None (licences and settings). | Large. The Canvas note lists what a course platform alone needs; SIS parts (report cards, transcripts, attendance records Florida requires, billing) add more. |
| Upkeep | Low. Watch API changes; renew push registrations weekly if used. | Licence renewal and the yearly enrolment count. | High and ongoing: hosting, security, student-data privacy, parent support, every new feature. |
| Main risk | School Pro can't take data in, so the tool has nowhere to write. | Pays for features that don't fix the main problem. | One technical owner carries a system holding student records. |

What the evidence supports:
- Option B alone does not end double entry, because Classroom's SIS export does not support School Pro.
- The cheapest next step for option A is to ask 2Kubes for a demo of the Classroom sync School Pro already advertises, before building anything.
- Parent logins and grades for parents are not available in Classroom in any edition, so they must come from School Pro (or a replacement) whatever is chosen.

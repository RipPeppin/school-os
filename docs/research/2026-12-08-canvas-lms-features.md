# What does Canvas LMS do, and how does it connect to Google Workspace?

Checked 2026-12-08. Purpose: scope a custom, self-hosted replacement for Canvas LMS (Instructure). Builds on [2026-12-07-unified-school-stack.md](2026-12-07-unified-school-stack.md) (the school's stack: SIS, Google Workspace, Zulip) and [2026-12-07-sis-alternatives-to-gibbon.md](2026-12-07-sis-alternatives-to-gibbon.md) (which notes Canvas is a learning platform, not an SIS). Facts in those files are linked, not repeated.

Instructure's Community guides moved from `community.canvaslms.com` to `community.instructure.com/en/kb/articles/...`. Those pages need JavaScript; I read them in a browser. The REST API docs moved to `developerdocs.instructure.com`.

## Not verified

- **Whether Instructure still publishes code to GitHub.** The FAQ says hosted code "is pushed the same day to GitHub". But the last commit on `master` is 2026-04-30 and the newest `stable/` branch is `stable/2026-05-20` (checked with `gh api` and `git ls-remote`). I found no announcement explaining the gap.
- **Whether the official Canvas Student, Teacher and Parent apps can sign in to a self-hosted Canvas, and get push notifications.** Push in the code goes through AWS SNS using an ARN stored on a developer key (`app/models/notification_endpoint.rb`). How Instructure's app keys reach a self-hosted server was not checked.
- **Which open-source features need extra paid or hosted services.** Inferred, not confirmed: `media_recording` submissions need a Kaltura account (the API docs say so), and `student_annotation` probably needs DocViewer (listed as not open source). Commons is "enabled by contacting Canvas Support", so I take it as hosted-only. It is not on the FAQ's list.
- **Classic Quizzes end of life.** Third-party pages say Instructure has set no end date. I did not find an Instructure statement.
- **Prices** for Canvas, Studio, "Canvas Plus" and "Canvas Next" packages. Not published on the pages read.
- **Google Assignments LTI on a self-hosted Canvas or a custom LMS.** On hosted Canvas, admins switch on an Instructure-provided *inherited* developer key (Client ID `170000000000573`). A self-hosted Canvas does not have that key. Google's Moodle setup uses LTI Dynamic Registration (`https://assignments.google.com/lti/register`), so a custom platform might register the same way. But Google lists only Canvas, Schoology and Moodle as supported. Untested.
- **Google Classroom and Canvas.** I found no Instructure or Google page describing a direct Canvas–Classroom integration. That is absence of evidence, not proof.
- **Canvas for Elementary's full feature list.** I read the FAQ, homeroom, important dates and schedule guides, not every C4E guide.
- **Community reports of self-hosting difficulty.** Only GitHub issues and the wiki were read. The community discussion pages (for example "Self deployed instance does not have new quizzes") need a login, so I quote only their search snippets as leads.
- **Code search coverage.** "Canvas does not call the Google Calendar API" rests on GitHub code search returning no hits for `googleapis.com/calendar` and `auth/calendar` in `instructure/canvas-lms`. GitHub's index can miss files.

## Answer

**Canvas** is a full course platform. It covers course content (modules, pages, files, syllabus), assignments with ten submission types, two quiz engines, a gradebook with weighting, grading schemes, late policies and posting policies, rubrics and outcomes (standards), calendar and scheduler, announcements, discussions, an internal inbox, notifications by email, SMS and push, roles and observers (parents), mobile apps, LTI 1.3, SIS CSV import and a large REST API.

**The open-source core (AGPL-3.0) is big, but not everything is in it.** Instructure keeps these out of the open-source code: **New Quizzes, Plagiarism Platform, proprietary SIS integrations, Canvas Data, DocViewer, New Analytics, Catalog, SCORM import, QR login** and others. Studio, Commons, Canvas Data 2 and Live Events delivery are hosted Instructure services. Open-source Canvas is Ruby on Rails with PostgreSQL 14+, Redis 6+, Node 20, Apache plus Passenger, a background job daemon and a separate Rich Content Editor API service. Instructure recommends **at least 8 GB RAM** on a single server.

**Google Calendar sync is one-way.** Canvas gives each user a private iCal (`.ics`) feed URL. The user adds it in Google Calendar "From URL". Google polls it; Canvas says updates "may take up to 24 hours". Nothing flows back from Google to Canvas. To Do items are left out, and new courses need a re-import. Canvas's code shows no Google Calendar API use.

**Google Docs and Drive work through the Google Assignments LTI 1.3 tool**, made by Google and supported only for Canvas, Schoology and Moodle. Each student gets a copy of a Doc, Sheet or Slides file, and grades go back to the Canvas gradebook. **Google sign-in** is an OpenID Connect provider in Canvas, with a hosted-domain filter and just-in-time account creation. SAML with Google as the IdP is also documented.

**For the pilot school**, the daily core is small: courses, assignments with Google Drive files, a gradebook with weighted categories and a grading scheme, a parent (observer) view, announcements, a calendar feed and Google sign-in. See the analysis at the end.

## Sources

Instructure, open source
- https://github.com/instructure/canvas-lms (README, AGPL-3.0, branches, commits, via `gh api`)
- https://github.com/instructure/canvas-lms/wiki/FAQ (what is not open source; last edited 2020-05-19)
- https://github.com/instructure/canvas-lms/wiki/Production-Start (last edited 2026-05-26)
- https://github.com/instructure/canvas-lms/issues/1592 ("Open Source for NEW QUIZZES?", open since 2020-03-22)
- Code files: `app/models/communication_channel.rb`, `app/models/notification_endpoint.rb`, `app/models/authentication_provider/google.rb`, `app/models/google_docs_collaboration.rb`, `app/models/conditional_release/`, `gems/live_events/lib/live_events/async_worker.rb`, `gems/plugins/` (all under https://github.com/instructure/canvas-lms/tree/master/)
- https://github.com/instructure/canvas-ios (README: AGPLv3; custom builds need a purchased PSPDFKit licence)
- https://github.com/instructure/canvas-android, https://github.com/instructure/canvas-rce-api (MIT), https://github.com/instructure/analytics (AGPL-3.0)

Instructure Community guides (all `https://community.instructure.com/en/kb/articles/` + the ID)
- 662797 subscribe to Calendar feed with Google Calendar; 662804 Calendar iCal feed
- 663779 Canvas for Elementary FAQ; 660775 homeroom content; 661390 important dates (observer); 662808 schedule (observer)
- 662894 notification settings; 662786 Canvas Parent app; 661195 observer pairing code; 387091 observer visibility and participation
- 660769 blueprint courses; 660867 Learning Mastery Gradebook; 662760 Mastery Paths; 662747 Conferences; 660680 moderated grading; 664277 hide student names / anonymous grading; 660696 peer review; 660689 group assignments; 660665 create an assignment
- 660669 weighted assignment groups; 660670 assignment group rules; 661124 grading schemes; 660858 late policy; 660843 posting policies; 660860 final grade override; 660827 grading periods
- 660934 outcome mastery scales; 662762 outcomes; 662771 rubrics; 662775 SpeedGrader
- 662768 New Quizzes; 660994 Classic quiz types; 661075 item banks
- 664351 Accessibility Checker; 662769 Rich Content Editor; 664521 Commons; 662746 Collaborations; 662752 ePortfolios
- 660700 Google Assignments LTI 1.3 (instructor); 661430 third-party authentication providers; 387357 Google SAML
- 660471 Studio; 662739 Course Analytics; 660752 Course Pacing; 662818 To Do list and dashboard sidebar
- 661567 user roles; 387045 account vs sub-account roles; 662785 Teacher app; 662784 Student app; 662865 Inbox; 662740 announcements; 662761 modules; 661441 Live Events via Canvas Data Services

Instructure developer docs
- https://developerdocs.instructure.com/services/canvas/sis/file.sis_csv
- https://developerdocs.instructure.com/services/canvas/resources/sis_imports.md
- https://developerdocs.instructure.com/services/canvas/resources/assignments.md
- https://developerdocs.instructure.com/services/canvas/resources/quiz_questions.md
- https://developerdocs.instructure.com/services/canvas/resources/calendar_events.md
- https://developerdocs.instructure.com/services/canvas/resources/appointment_groups.md
- https://developerdocs.instructure.com/services/canvas/resources/courses.md and accounts.md (course templates)
- https://developerdocs.instructure.com/services/canvas/resources/communication_channels.md
- https://developerdocs.instructure.com/services/canvas/external-tools/lti/file.tools_intro.md
- https://developerdocs.instructure.com/services/canvas/external-tools/lti/file.pns.md
- https://developerdocs.instructure.com/services/canvas/resources/names_and_role.md
- https://developerdocs.instructure.com/services/canvas/resources/line_items.md
- https://developerdocs.instructure.com/services/canvas/data-services/live-events/overview/file.data_service_introduction.md
- https://developerdocs.instructure.com/services/canvas/data-services/live-events/overview/file.data_service_setup.md
- https://developerdocs.instructure.com/services/dap/key-concepts.md (Canvas Data 2 = DAP)
- https://developerdocs.instructure.com/services/datasync/oneroster-v1p1-oas.md
- https://developerdocs.instructure.com/services/canvas/llms.txt (index of Canvas API pages)

Google
- https://support.google.com/edu/assignments/answer/9381694 (Use Assignments LTI with Canvas)
- https://support.google.com/edu/assignments/answer/9069147 (Set up Assignments / Drive LTI in Canvas)
- https://support.google.com/edu/assignments/answer/9069054 (About Assignments LTI: supported LMSs)
- https://support.google.com/edu/assignments/answer/17077791 (Set up Assignments LTI with Moodle: dynamic registration)
- https://support.google.com/edu/assignments/answer/14996805 (turn on Google Workspace LTI service; existence checked only)
- https://support.google.com/calendar/answer/37100 (add a calendar by URL)
- API docs for a custom build: listed in the Google section below (each returned HTTP 200 on 2026-12-08; contents not read in depth)

1EdTech specs (existence checked; not read in depth)
- https://www.imsglobal.org/spec/lti/v1p3, https://www.imsglobal.org/spec/lti-ags/v2p0, https://www.imsglobal.org/spec/lti-nrps/v2p0, https://www.imsglobal.org/spec/lti-dl/v2p0, https://www.1edtech.org/standards/oneroster

Key: **OSS** = in the open-source AGPL code. **Hosted/paid** = Instructure-only service or paid add-on. Guide IDs below refer to `https://community.instructure.com/en/kb/articles/<id>`.

## 1. Feature inventory

### Course structure

| Feature | What it does | OSS or paid | Source |
|---|---|---|---|
| Modules | Orders content by week or unit in a linear flow. Holds files, pages, discussions, assignments, quizzes. Drag and drop. | OSS | 662761 |
| Pages, files, syllabus, home page | Course content edited in the Rich Content Editor. The RCE is used in announcements, assignments, discussions, quizzes, pages and syllabus. | OSS (the RCE needs the separate `canvas-rce-api` service, MIT) | 662769; Production-Start wiki |
| Blueprint courses | A template course pushes content to linked courses. Can lock content, points, due dates and availability. Course settings and navigation can sync too. | OSS (`app/models/master_courses/`) | 660769 |
| Course templates | An account can mark a course as a template (`course[template]`) and set `course_template_id` for all new courses. | OSS | courses.md, accounts.md; `course.rb` |
| Course Pacing | Sets a pace so students with different start dates get the same time frame. Feature preview. | OSS (`course_pace.rb`) | 660752 |
| Grading periods | Date ranges (terms) with close dates and optional weights, set at the account level. | OSS | 660827 |

### Assignments

| Feature | What it does | OSS or paid | Source |
|---|---|---|---|
| Submission types | `online_upload`, `online_text_entry`, `online_url`, `media_recording` (only with the Kaltura plugin), `student_annotation`, `external_tool`, `discussion_topic`, `online_quiz`, `on_paper`, `none`. | OSS; media needs Kaltura; annotation probably needs DocViewer (unverified) | assignments.md; wiki FAQ |
| Grading types | `points`, `percent`, `letter_grade`, `gpa_scale`, `pass_fail`, `not_graded`. | OSS | assignments.md |
| Due and availability dates, overrides | Per-assignment dates, with different dates for sections, groups or students. | OSS (`assignment_override.rb`) | 660689 |
| Group assignments | Assigned to a group set; each group submits once. Groups can have their own dates. | OSS | 660689 |
| Peer review | Manual or automatic peer review assignment, optional anonymity. | OSS | 660696 |
| Moderated grading | Several graders give provisional grades; a moderator picks the final grade. | OSS | 660680; moderated_grading API |
| Anonymous grading | Hide student names in SpeedGrader, per grader or per assignment. | OSS | 664277 |
| Plagiarism Platform | Plagiarism tool framework. | Not OSS | wiki FAQ |

### Quizzes

| Feature | What it does | OSS or paid | Source |
|---|---|---|---|
| Classic Quizzes | Graded quiz, practice quiz, graded and ungraded survey. Question types: multiple choice, true/false, multiple answers, matching, multiple dropdowns, fill in multiple blanks, short answer, numerical, calculated (formula), essay, file upload, text only. Question groups and banks. | OSS (`app/models/quizzes/`); import and copy need the QTIMigrationTool | 660994; quiz_questions.md; Production-Start |
| New Quizzes | Separate quiz engine shown as an assignment. More item types, item banks with sharing and tags, outcomes per question, accessibility to WCAG 2.1. | **Not OSS** (hosted only) | 662768; 661075; wiki FAQ; issue #1592 |

### Gradebook and assessment

| Feature | What it does | OSS or paid | Source |
|---|---|---|---|
| Weighted assignment groups | Each group gets a percentage weight; group score = points earned ÷ points possible. | OSS | 660669 |
| Assignment group rules | Drop lowest or highest scores, "never drop" items. | OSS | 660670 |
| Grading schemes | Letter-grade cut-offs at account or course level. | OSS (`grading_standard.rb`) | 661124 |
| Late and missing policies | Automatic point deductions for late work; automatic score for missing work. | OSS (`late_policy.rb`) | 660858 |
| Posting policies | Grades are posted automatically or held until the teacher posts them. Course or assignment level. | OSS (`post_policy.rb`) | 660843 |
| Final grade override | Teacher enters a final grade different from the calculated one. Students do not see that it was overridden. Course opt-in. | OSS | 660860 |
| SpeedGrader | Grade and comment in one view, with document markup, rubric, text and media comments. | OSS; inline markup probably uses DocViewer (unverified) | 662775 |
| Rubrics | Criteria × performance levels; can be non-scoring and outcome-linked. | OSS | 662771 |
| Outcomes (standards) | Track mastery. Import account, state and Common Core standards. Mastery scales (default 0–4). | OSS (Academic Benchmark import is a plugin; the standards data is a licensed service, unverified) | 662762; 660934; `gems/plugins/academic_benchmark` |
| Learning Mastery Gradebook | Gradebook view by outcome rather than by assignment. Course opt-in. | OSS | 660867 |
| Custom gradebook columns, gradebook history | Extra notes columns; a log of grade changes. | OSS | canvas llms.txt (API list) |

### Calendar and planning

| Feature | What it does | OSS or paid | Source |
|---|---|---|---|
| Course, personal, group and account calendars | Events and assignments by context. Recurring events use iCalendar RRULEs. Section-specific dates. | OSS | calendar_events.md; 662797 sidebar list |
| Scheduler (appointment groups) | Teacher offers time slots; students or observers book them. Slots and bookings are stored as calendar events. | OSS (`appointment_group.rb`) | appointment_groups.md |
| iCal feed | Private `.ics` URL per user: items up to 366 days ahead and 30 days back, max 1,000 items, no To Do items. | OSS | 662804 |
| To Do list, Planner | Dashboard sidebar with upcoming work; student Planner notes. | OSS (`planner_note.rb`) | 662818; planner API |

### Communication

| Feature | What it does | OSS or paid | Source |
|---|---|---|---|
| Announcements | Broadcast to a course or sections. Replies do not go to the Inbox. | OSS | 662740 |
| Discussions | Threaded, graded or ungraded, group discussions. | OSS | 660782 (title only); permissions list |
| Inbox (conversations) | Internal messages, sorted by course. Users can reply by email. | OSS (`conversation.rb`) | 662865; 662894 |
| Notifications | Per-user, per-course settings: immediately, daily, weekly or off. Channels in code: email, SMS, push, Slack (Twitter deprecated). | OSS; push goes through AWS SNS | 662894; `communication_channel.rb`; `notification_endpoint.rb` |

### Roles, accounts and parents

| Feature | What it does | OSS or paid | Source |
|---|---|---|---|
| Account and sub-accounts | Root admins set permissions and settings that flow down; sub-account admins manage only their branch. | OSS | 387045 |
| Course roles | Five built-in roles: student, teacher, TA, designer, observer. Custom roles allowed. | OSS | 661567; SIS CSV `enrollments.csv` |
| Observer (parent) | Can see announcements, assignments, the calendar and the observed student's grades. Can message the teacher and the student. Cannot submit or post. | OSS | 387091 |
| Pairing codes | The student generates a 6-character code (case sensitive, valid 7 days or one use). The parent enters it to link. Also by SIS `user_observers.csv` or `observer_id` in enrollments. | OSS | 661195; SIS CSV |
| Canvas Parent app | Courses, grades, syllabus, assignments, events. Reminders and alerts as push notifications. Android and iOS. | App source AGPL; Instructure's push service and app keys are hosted (see Not verified) | 662786; canvas-ios README |
| Canvas Student and Teacher apps | Mobile access. The Teacher app covers grading, announcements, assignments, discussions and quizzes. | Same as above | 662784; 662785 |

### Other features

| Feature | What it does | OSS or paid | Source |
|---|---|---|---|
| Mastery Paths (conditional release) | Releases different content based on a score range on a graded item. | The 2020 FAQ lists it as not OSS, but `app/models/conditional_release/` is now in the repo. Treat as OSS, unverified at runtime. | 662760; repo |
| Collaborations | Shared Google Docs or Microsoft files (up to 50 users per Google collaboration). Students must link a Google account. | OSS (Google Drive client in the code) | 662746; `google_docs_collaboration.rb` |
| Conferences | Video meetings; BigBlueButton by default; best under 25 users. | OSS integration; the BigBlueButton server is yours to run or buy | 662747 |
| ePortfolios | Student portfolios. **Instructure retires them on 30 December 2026.** | OSS (`eportfolio.rb`) | 662752 |
| Accessibility Checker | Scans pages and assignments for a curated set of WCAG 2.1 rules: alt text, table headers and captions, heading order, lists, links. | OSS status of the new checker not confirmed | 664351 |
| Course Analytics (New Analytics) | Graphs of grades, activity and communication; message students by status. | **Not OSS** ("New Analytics"). An older AGPL `instructure/analytics` plugin exists. | 662739; wiki FAQ |
| Commons | A shared library of course resources across Canvas customers. | Hosted (switched on by Canvas Support) | 664521 |
| Canvas Studio | Video tool with timeline comments; "a legacy add-on now available with Canvas Plus and Canvas Next". | **Paid, hosted** | 660471 |
| Canvas Data 2 (DAP) | Bulk data export by Query API, CLI or client library. | **Hosted only** | dap/key-concepts.md; wiki FAQ |
| Catalog, SCORM import, DocViewer, QR login, commercial LMS migration tools, chat | As named. | **Not OSS** | wiki FAQ |

## 2. K–12 features

| Feature | What it does | OSS or paid | Source |
|---|---|---|---|
| Canvas for Elementary | A sub-account setting meant for K–5, usable for any grade. One **homeroom** course per teacher plus one course per subject, shown as **subject cards**. Homeroom has **Important Dates** and a weekly **Schedule** tab. Works with blueprints. SIS `courses.csv` has a `homeroom_course` column. | OSS status not confirmed (no `k5` model folder found; the feature is in the hosted product) | 663779; 660775; 661390; 662808; SIS CSV |
| Observer and parent features | See section 1. | OSS + apps | 387091; 661195; 662786 |
| Standards-based grading | Outcomes, mastery scales, outcome-aligned rubrics and the Learning Mastery Gradebook. | OSS | 662762; 660934; 660867 |
| SIS sync | CSV zip import: users, accounts, terms, courses, sections, enrollments, groups, cross-lists, observers, admins, logins. Batch and diffing modes. | OSS for CSV. A standard install accepts only `instructure_csv`. Named SIS connectors (PowerSchool and others) are proprietary. | sis_csv; sis_imports.md; wiki FAQ |

## 3. Integrations

| Integration | What it does | OSS or paid | Source |
|---|---|---|---|
| LTI 1.1 / 1.3 | External tools in course navigation, account and user navigation, the RCE button, module links, assignments and homework submission. | OSS | file.tools_intro.md |
| LTI Advantage: Deep Linking | The tool returns content to place in the RCE, modules or assignments. | OSS | file.content_item.md (linked from tools_intro) |
| LTI Advantage: Names and Role Provisioning (NRPS v2) | The tool reads the course roster; scope `contextmembership.readonly`. | OSS | names_and_role.md |
| LTI Advantage: Assignment and Grade Services (AGS v2) | Line items, scores and results go back to the gradebook. | OSS | line_items.md; tools_intro |
| LTI Platform Notification Service | Webhook-style notices to tools outside a user session. | OSS | file.pns.md |
| REST API and GraphQL | Covers nearly every object (courses, assignments, calendar, outcomes, planner, SIS imports and more). | OSS | canvas llms.txt |
| Live Events | Event stream (submissions, page views, course changes) as Canvas JSON or IMS Caliper. Hosted customers subscribe through Canvas Data Services to AWS SQS or a signed HTTPS webhook. | The OSS code emits to **AWS Kinesis**. The SQS/webhook subscription UI is a hosted service. | data_service_introduction.md; data_service_setup.md; `async_worker.rb` |
| OneRoster | Instructure exposes OneRoster v1.1 through its **Data Sync** product, not through core Canvas. | Hosted / paid | datasync/oneroster-v1p1-oas.md; sis_imports.md |
| Canvas Data 2 | See section 1. | Hosted | dap/key-concepts.md |

## 4. Google Workspace

### What Canvas does with Google

| Integration | How it works | Notes | Source |
|---|---|---|---|
| **Google Calendar** | **One-way iCal feed.** The user copies the Calendar Feed URL from Canvas and adds it in Google Calendar ("Add other calendars" > From URL). Google pulls the feed periodically; Canvas says changes "may take up to 24 hours". | Nothing goes from Google to Canvas. To Do items are not included; max 1,000 items; a re-import is needed after joining a new course. No Google Calendar API calls found in the Canvas code. | 662797; 662804; https://support.google.com/calendar/answer/37100 |
| **Google Assignments LTI 1.3** | Google's own tool. Teacher picks External Tool > Google Assignments. Each student gets a copy of the Doc, Sheet or Slides file, saved in their Drive. Grade in Google's grader or SpeedGrader; grades go to the Canvas gradebook. Originality reports (student-to-student matches need Education Plus). | Not for group assignments. Supported LMSs: Canvas, Schoology, Moodle only. It replaces the old Google Apps LTI, which Instructure stopped supporting in October 2023. | 660700; https://support.google.com/edu/assignments/answer/9381694; …/9069054 |
| **Google Drive as a submission source** | Through the Assignments/Drive LTI: a student picks a Drive file under File Upload. Teachers embed Drive files in the RCE and add Drive files to modules. | Admin turns on the inherited developer key and installs by Client ID `170000000000573` (hosted Canvas). | https://support.google.com/edu/assignments/answer/9069147 |
| **Google Docs collaborations** | Built-in collaboration type using the user's linked Google account. | OSS code uses Drive scopes `drive.file` and `drive.appdata`. | 662746; `gems/google_drive` |
| **Google sign-in** | Canvas has a Google provider built on OpenID Connect, with a hosted-domain filter and just-in-time provisioning. Login attribute `sub` or `email`. SAML with Google as the IdP is also documented. | OSS | 661430; 387357; `authentication_provider/google.rb` |
| **Google Classroom** | No integration found. | Unverified (absence of evidence) | — |

### Google APIs a custom build would need

| Need | Google API | Docs |
|---|---|---|
| Sign in with school Google accounts; restrict to the school domain (`hd` claim) | Google Identity, OpenID Connect | https://developers.google.com/identity/openid-connect/openid-connect |
| Read staff and student accounts, groups and org units for rostering | Admin SDK Directory API | https://developers.google.com/workspace/admin/directory/v1/guides |
| Copy a template Doc per student, set permissions, read the file at submission | Google Drive API | https://developers.google.com/workspace/drive/api/guides/about-sdk |
| Let users pick a Drive file in the browser | Google Picker API | https://developers.google.com/workspace/drive/picker/guides/overview |
| Write due dates into students' Google Calendars (real push, not an iCal feed) | Google Calendar API | https://developers.google.com/workspace/calendar/api/guides/overview |
| Read or sync Classroom courses, rosters, coursework and grades | Google Classroom API | https://developers.google.com/workspace/classroom/guides/get-started |

An iCal feed, like Canvas's, needs no Google API at all. Only a true push into Google Calendar needs the Calendar API.

## 5. Self-hosting open-source Canvas

| Topic | Finding | Source |
|---|---|---|
| Licence | AGPL-3.0. Instructure dual-licenses (it keeps copyright through a contributor agreement) and sells the hosted version. | repo; wiki FAQ |
| Stack | Ruby on Rails (Ruby ≥ 3.4.1; 3.5+ experimental), PostgreSQL 14, Redis 6+ (required for OAuth2 and other features), Node 20 and Yarn, Apache + Passenger, a background job daemon (`script/canvas_init`) that "must" run, a separate RCE API service, QTIMigrationTool for quiz import, SMTP for mail, a separate `files_domain` for safe file hosting. | Production-Start; `Gemfile.d/_before.rb`; `package.json` |
| Server size | "Canvas likes RAM… we recommend a server with at least 8GB RAM, especially if everything is being run on one server." Written and tested on Ubuntu 22.04 LTS. A dedicated job server is advised. | Production-Start |
| Missing in open source | New Quizzes, Plagiarism Platform, proprietary SIS integrations, commercial LMS migration tools, chat, SCORM import, Catalog, Canvas Data, DocViewer, New Analytics, QR login, hosted-only tweaks. Also hosted or paid: Studio, Commons, Data Services (Live Events subscriptions), Data Sync / OneRoster. | wiki FAQ; 660471; 664521; data_service_setup.md; datasync |
| Mobile | App source is AGPLv3. Custom builds need your own PSPDFKit licence. Push uses AWS SNS. Whether the store apps work with a self-hosted server is unverified. | canvas-ios README; `notification_endpoint.rb` |
| Community and difficulty | Support is a Google Group mailing list and GitHub issues; no paid support for self-hosters. The New Quizzes open-source request (#1592) has been open since 2020 with no Instructure answer. Install issues in GitHub involve webpack builds and LTI key setup. Public code updates seem to stop after May 2026 (see Not verified). | wiki FAQ; issues #1592, #1492, #1748; `gh api` |
| Product direction | Classic Quizzes get no new features; ePortfolios retire 30 December 2026; Studio is now sold inside "Canvas Plus" / "Canvas Next" packages. | 662768; 662752; 660471 |

## 6. Smallest core a replacement needs (analysis, not sourced fact)

This section is my judgement for a small K–12 school that already uses Google Workspace and plans an SIS (Gibbon or similar, see [2026-12-07-unified-school-stack.md](2026-12-07-unified-school-stack.md)). It is not taken from any source.

**Build first: used every day**

1. **Google sign-in (OIDC)**, limited to the school domain. Roster from the SIS, or Admin SDK Directory for staff.
2. **Courses and sections**, with a simple ordered list of units (a light version of modules) holding text, links and Drive files.
3. **Assignments**: title, instructions, due date, points or a grading scheme. Submission by Drive file (Drive API copy-per-student, like Google Assignments), text entry or "on paper". Per-student date overrides.
4. **Gradebook**: weighted categories, a letter-grade scheme, grading periods (quarters), late and missing marks, a teacher-controlled "post grades" switch, and final grade override.
5. **Simple grading view** (a basic SpeedGrader): open the Drive file, enter score and comment.
6. **Parent view**: an observer linked to a student, read-only grades, assignments and announcements, plus email notifications. The SIS may already cover this; decide which system owns parent messages.
7. **Announcements** to a class, sent by email.
8. **Calendar feed**: a per-user `.ics` URL. This matches what Canvas actually does and needs no Google API.

**Add later, if teachers ask**

- Rubrics, then outcomes and a mastery gradebook (standards-based grading).
- Quizzes with auto-graded multiple choice, true/false and short answer. Google Forms may be enough at first.
- Discussions; a homeroom/subject-card dashboard for K–5 (the Canvas for Elementary pattern).
- Push into Google Calendar through the Calendar API.

**Skip**

- Blueprint courses, Commons, course templates, Mastery Paths, moderated grading, peer review, anonymous grading, ePortfolios (Instructure itself is retiring them), Conferences (Google Meet exists), collaborations (Google Docs sharing exists), Live Events, Canvas Data-style export, the internal Inbox (email and the SIS cover it), LTI hosting, SCORM, plagiarism checks, analytics dashboards and native mobile apps (a phone-friendly web app first).

**The main risk** is that Google Classroom already does most of this core list for free. The scoping question is which gaps in Classroom (a weighted gradebook with letter grades and quarters, the parent view, the SIS link) justify building and running a new system.

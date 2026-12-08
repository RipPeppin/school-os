# Privacy rules: who sees what, how long we keep it, breach plan, AI vendors

Checked 2026-12-08. Question (school-os issue [#24](https://github.com/Today20092/school-os/issues/24)): which privacy laws apply to a small US private K-12 school using school-os, and what should school-os do by default about who sees what, retention, deletion, audit logs, breaches, photos and outside processors such as AI vendors?

This is research, not legal advice. A school, or school-os before it runs a hosted service, should have a lawyer confirm the parts it relies on.

Statute and regulation text was read on 2026-12-08 from eCFR (34 CFR 99, 34 CFR 98, 16 CFR 312), the Federal Register, Cornell LII (20 U.S.C. 1232h), the FTC's COPPA FAQ, the U.S. Department of Education (ED) Student Privacy Policy Office, the FCC and the Florida Senate's 2026 statutes. Florida public-school retention periods come from the Florida Department of State's records schedule GS7 (June 2023), used here only as a benchmark. Florida-only obligations for the pilot school are in the pilot school's private notes.

## Answer (short)

- **FERPA only applies if the school gets money from an ED program.** It covers an institution "to which funds have been made available under any program administered by the Secretary" ([34 CFR 99.1(a)](https://www.ecfr.gov/current/title-34/section-99.1)). ED says private K-12 schools "generally do not receive such funding and are, therefore, generally not subject to FERPA" ([ED parent guide](https://studentprivacy.ed.gov/sites/default/files/resource_document/file/A%20parent%20guide%20to%20ferpa_508.pdf)). Students getting services under an ED program (for example Title I equitable services run by the public district) does **not** bring the school under FERPA if no funds go to the school ([99.1(b)](https://www.ecfr.gov/current/title-34/section-99.1)). E-Rate is an FCC program, so it brings CIPA duties, not FERPA ([FCC CIPA](https://www.fcc.gov/consumers/guides/childrens-internet-protection-act)). State scholarship money is state money, so it does not trigger FERPA either.
- **Build to FERPA anyway.** Some schools using school-os will take ED funds, parents expect FERPA-style rights, and FERPA's rules (role-based access, a log of disclosures, a 45-day access deadline, directory-information opt-out) are a good, well-known design target that costs little.
- **COPPA applies to the operator of an online service, not to the school.** It covers commercial operators collecting personal information from children under 13 and excludes nonprofits exempt under FTC Act s.5 ([16 CFR 312.2](https://www.ecfr.gov/current/title-16/section-312.2)). A paid hosted school-os would be an operator. A school can consent for parents only when the data is used "for the use and benefit of the school, and for no other commercial purpose" ([FTC FAQ N.1–N.2](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions)). The 2025 amendments (in force 2025-06-23, compliance by 2026-04-22) added a **written information security program** and a **written data retention policy**, and banned keeping children's data indefinitely ([90 FR 16918](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule); [312.8](https://www.ecfr.gov/current/title-16/section-312.8), [312.10](https://www.ecfr.gov/current/title-16/section-312.10)). The FTC **did not** codify the school-consent exception; it still relies on its FAQ guidance.
- **PPRA** (surveys on sensitive topics) only applies inside ED-funded programs ([20 U.S.C. 1232h](https://www.law.cornell.edu/uscode/text/20/1232h); [34 CFR 98.1](https://www.ecfr.gov/current/title-34/section-98.1)). school-os should still flag surveys that ask about its eight sensitive topics.
- **State law is where most private-school duties are.** Breach-notice laws apply whatever the funding. Florida, for example, requires notice to people within **30 days**, notice to the Attorney General when 500 or more state residents are affected, and requires a **vendor** ("third-party agent") to tell the school within **10 days** ([Fla. Stat. 501.171](https://www.flsenate.gov/Laws/Statutes/2026/501.171)). Many state student-privacy laws (Florida's s.1002.22, s.1002.222 and s.1006.1494) cover only public schools.
- **Retention:** no federal law sets retention periods for a private school. FERPA forbids destroying a record while a parent's request to see it is pending ([99.10(e)](https://www.ecfr.gov/current/title-34/section-99.10)), and COPPA forbids keeping children's data longer than needed. A typical state rule (Florida's) splits records into **permanent** (identity, parents, enrollment dates, days present and absent, courses and grades, graduation) and **temporary** (health, test scores, comments, discipline) ([Fla. Stat. 1002.42(3)](https://www.flsenate.gov/Laws/Statutes/2026/1002.42)). The defaults below follow that split.
- **Vendors and AI:** before student data goes to any processor, the school needs a written agreement that keeps the vendor under the school's control, limits use to the school's purpose, bans sale, advertising and model training, requires deletion and breach notice, and lists sub-processors. That is FERPA's school-official test ([99.31(a)(1)(i)(B)](https://www.ecfr.gov/current/title-34/section-99.31)) plus the FTC's school-consent conditions. AI features in school-os are **off by default** and send the minimum.

## Not verified

- **Whether a nonprofit private school is a "commercial entity"** under state breach laws such as Fla. Stat. 501.171(1)(b). The definition lists corporations and associations "or other commercial entity"; it is unclear for a nonprofit. The defaults assume it is covered.
- **Whether a school that self-hosts school-os is a COPPA "operator."** That depends on whether the service is "operated for commercial purposes" and on the nonprofit exclusion. Not settled here.
- **ED's proposed FERPA amendments.** The FTC said ED plans to amend FERPA's third-party disclosure rules ([90 FR 16918](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule)). We did not find a published final rule as of 2026-12-08.
- **Other states' breach and student-privacy laws.** Only Florida's were read. A hosted service with schools in several states must follow each state's law.
- **Tax and billing record retention** (IRS, payment processors). Not researched; the billing retention default below is a placeholder.
- **Health-privacy laws** (HIPAA, state medical-record laws) for school nurse notes. Not researched. GS7 gives a 7-year benchmark only.
- **Any state AI-specific student-data law.** None found; not searched exhaustively.
- **ED's 2014 "Protecting Student Privacy While Using Online Educational Services" guidance** was found but its PDF text was not read; the vendor checklist below cites the regulation and FTC FAQ instead.

## 1. Which laws apply

| Law | Applies to a private school when | What it requires (short) | Source |
|---|---|---|---|
| FERPA | It receives funds from an ED-administered program, directly or as a sub-recipient ([99.1(a), (c)](https://www.ecfr.gov/current/title-34/section-99.1)). Not when students only get non-monetary benefits ([99.1(b)](https://www.ecfr.gov/current/title-34/section-99.1)). | Annual notice of rights ([99.7](https://www.ecfr.gov/current/title-34/section-99.7)); access within 45 days ([99.10(b)](https://www.ecfr.gov/current/title-34/section-99.10)); amendment rights; consent before disclosure, with exceptions ([99.31](https://www.ecfr.gov/current/title-34/section-99.31)); a record of each request and disclosure kept as long as the records ([99.32](https://www.ecfr.gov/current/title-34/section-99.32)); directory-information notice and opt-out ([99.37](https://www.ecfr.gov/current/title-34/section-99.37)). | eCFR, [ED letter, 2002](https://studentprivacy.ed.gov/resources/letter-parent-regarding-applicability-ferpa-private-schools-october-2002) |
| COPPA | The duty falls on the commercial operator of the online service. The school can give consent for parents in the education-only case. | Notice, verifiable parental consent (or school consent), parent review and deletion, separate consent for disclosure to third parties unless integral ([312.5(a)(2)](https://www.ecfr.gov/current/title-16/section-312.5)), written security program ([312.8](https://www.ecfr.gov/current/title-16/section-312.8)), written retention policy published in the notice ([312.10](https://www.ecfr.gov/current/title-16/section-312.10)). Photos, voice, persistent identifiers and biometrics are personal information ([312.2](https://www.ecfr.gov/current/title-16/section-312.2)). | eCFR, [FTC FAQ section N](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions) |
| PPRA | Inside an "applicable program" (ED-funded) ([1232h](https://www.law.cornell.edu/uscode/text/20/1232h), [98.1](https://www.ecfr.gov/current/title-34/section-98.1)). | Consent before a required survey reveals political beliefs, mental or psychological problems, sex behaviour, illegal or self-incriminating behaviour, critical appraisals of family, privileged relationships, religion, or income. | Cornell LII |
| CIPA | The school takes E-Rate discounts. | Internet safety policy, filtering, and a policy on "unauthorized disclosure, use, or sharing of minors' personal information"; certified on the E-Rate application. | [FCC](https://www.fcc.gov/consumers/guides/childrens-internet-protection-act) |
| State breach law | Usually any business holding residents' personal information. Florida's covers "commercial entities" and their vendors. | Reasonable security, notice deadlines, disposal (see section 3). | [Fla. Stat. 501.171](https://www.flsenate.gov/Laws/Statutes/2026/501.171) |
| State private-school record rules | Varies by state. Florida requires private schools to keep an enrollment and attendance register ([1003.23(2)](https://www.flsenate.gov/Laws/Statutes/2026/1003.23)) and, if the school closes, to transfer permanent records ([1002.42(3)](https://www.flsenate.gov/Laws/Statutes/2026/1002.42)). | Details in the pilot school's private notes. | Florida Senate |
| State likeness law | Commercial or advertising use of a student's photo. Florida needs express written or oral consent ([540.08](https://www.flsenate.gov/Laws/Statutes/2026/540.08)). | Matters for marketing photos, not class use. | Florida Senate |

Florida's public-school student-privacy laws (s.1002.22, s.1002.222 with its ban on collecting biometrics, religion and political affiliation, and the vendor law s.1006.1494) define their scope by public institutions or by s.1000.04(2), so they do not bind a private school ([1002.22(1)](https://www.flsenate.gov/Laws/Statutes/2026/1002.22), [1002.222(1)](https://www.flsenate.gov/Laws/Statutes/2026/1002.222), [1006.1494(1)(c)](https://www.flsenate.gov/Laws/Statutes/2026/1006.1494)). They are still good defaults: school-os does not collect biometrics, religion or political data.

## 2. Retention: what to keep and for how long

No federal law sets retention periods for a private school. The limits that do exist:

- Don't destroy a record while a request to see it is open ([FERPA 99.10(e)](https://www.ecfr.gov/current/title-34/section-99.10)).
- Keep the disclosure log as long as the record ([99.32(a)(2)](https://www.ecfr.gov/current/title-34/section-99.32)).
- Don't keep children's online data "indefinitely"; have a written retention policy with deletion timeframes ([COPPA 312.10](https://www.ecfr.gov/current/title-16/section-312.10)).
- Dispose of personal information so it is "unreadable or undecipherable" ([Fla. Stat. 501.171(8)](https://www.flsenate.gov/Laws/Statutes/2026/501.171)).

For the periods themselves, the closest public benchmark is Florida's schedule for **public** schools, GS7 ([PDF](https://dos.fl.gov/media/706722/gs7-june-2023.pdf)). It does not bind private schools.

| Record (GS7 item) | GS7 retention |
|---|---|
| Permanent student record, "Category A" (#90) | Permanent |
| Temporary student record, "Category B": health, test scores, comments, discipline (#91) | 3 school years |
| Student attendance (#9) | 3 fiscal years, or until audits are released |
| Absence notes (#1) | 30 days after the grading period, once any grade appeal has expired |
| Teacher grade books (#59) | 3 fiscal years |
| Final and interim grades (#57, #58) | Until posted to the permanent record |
| Student class work (#89) | Until no longer useful |
| Medical or health care records (#158) | 7 years after last contact |
| Discipline, major (#26) | 3 school years |
| Discipline, minor (#27) | End of school year |
| Accident reports (#2) | 4 years |
| Access log for student records (#111) | Permanent |
| Release authorizations (#131) | 4 years after release or expiry |
| Directory-information opt-outs (#164) | Until superseded |
| Photo, video and audio consents (#159) | 3 school years |
| Field trip and activity permissions (#37) | End of school year |

## 3. Breach notification

- **FERPA and COPPA have no breach-notice rule.** The word "breach" does not appear in 34 CFR 99 or 16 CFR 312 (searched 2026-12-08). COPPA does require the written security program ([312.8](https://www.ecfr.gov/current/title-16/section-312.8)). FERPA requires "reasonable methods" to limit access ([99.31(a)(1)(ii)](https://www.ecfr.gov/current/title-34/section-99.31)).
- **State law sets the deadlines.** Florida's [501.171](https://www.flsenate.gov/Laws/Statutes/2026/501.171) is a typical example:
  - A breach is "unauthorized access of data in electronic form containing personal information" (1)(a). Personal information is a name plus a sensitive item: an SSN or ID number, a financial account with its code, medical or health information, health insurance numbers, biometrics, or geolocation. A username or email with its password also counts (1)(g). Encrypted data is excluded.
  - **People affected:** notice within 30 days of finding the breach, by mail or email, giving the date, what was accessed and a contact (4). Police can ask for a delay (4)(b). If an investigation finds no likely identity theft or financial harm, no notice is needed, but that finding must be written, kept for **5 years**, and sent to the Attorney General within 30 days (4)(c).
  - **Attorney General:** if 500 or more state residents are affected, within 30 days (3), plus 15 more days if the reason for the delay is given in writing.
  - **Credit bureaus:** if more than 1,000 people are affected (5).
  - **A vendor** must tell the school within **10 days** (6)(a).
  - Enforced as an unfair trade practice, with civil penalties of up to $500,000 per breach. There is no private right to sue (9), (10).
- Grades and attendance alone are not "personal information" under this definition. Health notes, and logins with passwords, are. A school should still tell families about any exposure of student records. The duty to notify is the legal floor, not the goal.

## 4. Vendors, AI and other processors

Before student data goes to any outside processor (AI model API, email or SMS sender, file storage, error tracking), the school or school-os needs:

1. **A written agreement that puts the vendor under the school's direct control.** The vendor uses the data only for the school's service and does not pass it on. These are FERPA's three school-official conditions ([99.31(a)(1)(i)(B)](https://www.ecfr.gov/current/title-34/section-99.31)), and the annual FERPA notice must say who counts as a school official ([99.7(a)(3)(iii)](https://www.ecfr.gov/current/title-34/section-99.7)).
2. **Education-only use.** For under-13s, the school can consent for parents only when the vendor uses the data for the school "and for no other commercial purpose." Advertising, building profiles, or training a model for the vendor's own products is another commercial purpose and needs parental consent ([FTC FAQ N.1, N.2, N.5](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions)). The vendor must give the school the same notice it would give a parent, and must let the school review and delete the data.
3. **The data processing agreement must cover:** purpose limits; no sale, no ads and no training; data minimization; security (a written program as in [312.8](https://www.ecfr.gov/current/title-16/section-312.8)); a list of sub-processors with notice of changes; breach notice to the school within 10 days at most (the Florida vendor deadline in [501.171(6)](https://www.flsenate.gov/Laws/Statutes/2026/501.171)); deletion or return at the end of the contract and on request; where data is stored; and audit or report rights.
4. **A notice to parents** listing the services the school consented to (an FTC best practice, [FAQ N.4](https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions)).
5. **Separate consent** where a third-party disclosure is not integral to the service ([312.5(a)(2)](https://www.ecfr.gov/current/title-16/section-312.5)).

**What school-os as a hosted service would need:** a standard DPA that schools sign, which meets points 1 to 3, with school-os as the school's processor (FERPA school official, COPPA operator, Florida "third-party agent"). It also needs a public sub-processor list, a published children's data retention policy ([312.10](https://www.ecfr.gov/current/title-16/section-312.10)), a written security program with a named coordinator and yearly risk assessment ([312.8(b)](https://www.ecfr.gov/current/title-16/section-312.8)), and a 10-day breach-notice promise to schools. Each AI or other processor school-os uses must sign the same terms with school-os.

## 5. Photos and directory information

- FERPA's "directory information" can include name, address, phone, email, **photograph**, date and place of birth, grade level, enrollment status, dates of attendance, activities and sports, honors, and previous school. It never includes an SSN ([99.3](https://www.ecfr.gov/current/title-34/section-99.3)). Disclosing it needs an annual notice saying which items are directory information, the right to opt out, and the opt-out deadline ([99.37(a)](https://www.ecfr.gov/current/title-34/section-99.37)). An opt-out cannot stop the school from using a student's name or school email inside the student's own class ([99.37(c)](https://www.ecfr.gov/current/title-34/section-99.37)), and an opt-out made while enrolled still holds after the student leaves ([99.37(b)](https://www.ecfr.gov/current/title-34/section-99.37)).
- Under COPPA a photo or video with a child's image is personal information ([312.2](https://www.ecfr.gov/current/title-16/section-312.2)).
- Commercial or advertising use of a likeness needs express consent in Florida ([540.08](https://www.flsenate.gov/Laws/Statutes/2026/540.08)). Other states have similar laws (not checked).

## 6. Recommended defaults for school-os

These go beyond the legal minimum on purpose: we build to FERPA even where it does not apply, and treat health notes and logins as breach-notifiable data.

### Who sees what

"Own" means the person's own record, or their own child's. "Class" means students in sections the teacher teaches this term. Every row is a permission, so a school can narrow it. Widening a row past this table is shown as a warning in settings.

| Data | Principal | Office | Billing | Teacher | Parent | Student |
|---|---|---|---|---|---|---|
| Name, grade, class list, photo | All | All | All (name and grade only) | Class | Own; classmates' names only in shared class spaces | Own; classmates' names in class |
| Family contacts (address, phone, email) | All | All | Billing contact only | Class (phone and email only) | Own | No |
| Custody and pick-up restrictions | All | All | No | Class (a flag only, with the office as contact) | Own | No |
| Attendance | All | All | No | Class | Own | Own |
| Assignments, grades, feedback | All | Report cards and transcripts only | No | Class | Own | Own |
| Report cards and transcripts | All | All | No | Class, current term | Own | Own |
| Health notes and allergies | All | All | No | Class: an alert flag and the care instructions only | Own | Own (read) |
| Discipline notes | All | All | No | Own entries, plus class flags | Own (once shared by the school) | Own (once shared) |
| Messages | Only threads they are in. Opening other threads needs a recorded reason (see audit log) | Same as Principal | Only threads they are in | Only threads they are in | Only threads they are in | Only threads they are in |
| Photos and media | All | All | No | Class | Own child; class photos only of students without an opt-out | Own; class as for parents |
| Invoices and payments | All | View only | All | No | Own | No |
| Audit log | All | Own actions | Own actions | Own actions | Disclosures of own child's record | No |
| School settings and roles | All | No | No | No | No | No |

- Students under 13 get no direct messages with other students by default. Student-to-student messaging is a school setting, off by default.
- A "former student" keeps only permanent-record fields visible to Principal and Office.

### Retention defaults (school can change, within limits)

| Record type | Default | Notes |
|---|---|---|
| Permanent record (identity, parents' names, enrollment and withdrawal dates, yearly days present and absent, courses and final grades, graduation) | Keep permanently | Matches Fla. Stat. 1002.42(3)(a)1 and GS7 #90. Export packet when a school closes. |
| Daily attendance marks | 3 school years after the year ends, then keep only the yearly totals | GS7 #9 |
| Absence notes uploaded by parents | 1 school year | Longer than GS7 #1, to allow for disputes |
| Assignment-level grades and teacher gradebook | 3 school years after the course ends | GS7 #59. Final grades are already in the permanent record. |
| Student submissions and class work | 1 school year after the course ends; students can export first | GS7 #89 |
| Health notes and allergies | While enrolled, then 7 years after the student leaves (Principal only) | GS7 #158. Mark as breach-sensitive. |
| Discipline notes | Minor: end of school year. Major: 3 school years | GS7 #26, #27 |
| Messages and announcements | 2 school years after the year ends | No legal rule found. School can shorten. |
| Photos and media | 1 school year after the year ends, unless saved to a yearbook album | |
| Media and directory consents and opt-outs | Until replaced, then 3 school years | GS7 #159, #164 |
| Disclosure log (who received a record, and why) | As long as the student record exists | FERPA 99.32(a)(2) |
| Routine access audit log | 3 years | Disclosure entries are kept longer, as above |
| Breach records and "no harm" findings | 5 years | Fla. Stat. 501.171(4)(c) |
| Billing | Placeholder: 7 years | Not verified |
| Accounts of people who left | Disabled at once; personal data deleted 1 year after leaving, except permanent-record fields | |

### Deletion and export

- **Legal hold and open access requests block deletion** ([99.10(e)](https://www.ecfr.gov/current/title-34/section-99.10)). The purge job skips held records and reports them.
- Deletion is two steps: the record is hidden at once, and purged after 30 days. Backups age out on their own fixed cycle (for example 35 days), which the school's retention policy states.
- A parent's request to delete a child's data deletes everything except permanent-record fields and logs the school must keep, and tells the parent what was kept and why. That matches COPPA's parent deletion right ([312.6](https://www.ecfr.gov/current/title-16/section-312.6)) and FERPA's disclosure log.
- **Export:** a parent or eligible student can download their own record (grades, attendance, submissions, messages they are in) as PDF plus JSON. The school can export everything (ADR 0004 already makes one database per school easy to move). Access requests show a 45-day countdown ([99.10(b)](https://www.ecfr.gov/current/title-34/section-99.10)).
- Offline data in the browser is wiped at logout (ADR 0003); nothing sensitive goes into the service worker cache.

### Audit log contents

Append-only, kept as in the retention table. Each entry: when, who (user and role), what action, which record (type, ID, student), from where (IP address, device), and a **reason** for sensitive reads. Log:

- every disclosure outside the school (export, share, vendor send), with the recipient and their "legitimate interest" ([99.32(a)(3)](https://www.ecfr.gov/current/title-34/section-99.32));
- changes to grades, attendance, health and discipline, with the old and new value;
- views of health notes, custody notes and other people's message threads;
- role and permission changes, sign-ins, failed sign-ins and password resets;
- bulk exports, deletions, legal holds, and AI or vendor sends (which fields, which vendor).

### Breach runbook (outline)

1. **Detect and contain** (hour 0): revoke sessions and keys, preserve logs, and start an incident record with the time of discovery. The 30-day clock in states like Florida starts at "determination of the breach or reason to believe".
2. **Scope** (days 1–5): which schools, people and fields; whether the data was encrypted; whether it includes legal "personal information" (health, logins, ID numbers).
3. **Hosted service:** tell each affected school within **10 days** at most ([501.171(6)](https://www.flsenate.gov/Laws/Statutes/2026/501.171)), with everything the school needs to send its own notices.
4. **Decide notices** (by day 20): families (by email and mail); the state Attorney General if 500 or more residents; credit bureaus if more than 1,000; other states' rules for out-of-state families. If notice is not given, write down why and keep it for 5 years.
5. **Notify** (by day 30): the date, what was accessed, what we are doing, and a contact.
6. **Review**: root cause, fixes, and an update to the written security program ([COPPA 312.8(b)](https://www.ecfr.gov/current/title-16/section-312.8)).

### AI features

- Off by default. Each AI feature is a module the school turns on, naming the vendor, after a DPA meeting section 4 is in place.
- Send the minimum: no names or IDs where the task does not need them. No health, custody or discipline data.
- Vendor terms must forbid training and retention beyond the request. Use a zero-retention API mode where the vendor offers one.
- Log every send in the audit log, and list each enabled AI vendor on the school's parent notice page.

## Sources

- 34 CFR Part 99 (FERPA), eCFR, current as of 2026-12-08: https://www.ecfr.gov/current/title-34/part-99 (sections 99.1, 99.3, 99.7, 99.10, 99.31, 99.32, 99.37)
- 34 CFR Part 98 (PPRA), eCFR: https://www.ecfr.gov/current/title-34/part-98
- 20 U.S.C. 1232h (PPRA), Cornell LII: https://www.law.cornell.edu/uscode/text/20/1232h
- 16 CFR Part 312 (COPPA Rule, as amended 90 FR 16977), eCFR: https://www.ecfr.gov/current/title-16/part-312 (sections 312.2, 312.5, 312.6, 312.8, 312.10)
- FTC, COPPA final rule amendments, 90 FR 16918, 2025-04-22: https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule
- FTC, Complying with COPPA: Frequently Asked Questions, section N: https://www.ftc.gov/business-guidance/resources/complying-coppa-frequently-asked-questions
- ED Student Privacy Policy Office, A Parent Guide to FERPA (2020): https://studentprivacy.ed.gov/sites/default/files/resource_document/file/A%20parent%20guide%20to%20ferpa_508.pdf
- ED, Letter to Parent Regarding Applicability of FERPA to Private Schools (October 2002): https://studentprivacy.ed.gov/resources/letter-parent-regarding-applicability-ferpa-private-schools-october-2002
- FCC, Children's Internet Protection Act: https://www.fcc.gov/consumers/guides/childrens-internet-protection-act
- Florida Statutes 2026: s.501.171 https://www.flsenate.gov/Laws/Statutes/2026/501.171 ; s.1002.42 https://www.flsenate.gov/Laws/Statutes/2026/1002.42 ; s.1003.23 https://www.flsenate.gov/Laws/Statutes/2026/1003.23 ; s.1002.22 https://www.flsenate.gov/Laws/Statutes/2026/1002.22 ; s.1002.222 https://www.flsenate.gov/Laws/Statutes/2026/1002.222 ; s.1006.1494 https://www.flsenate.gov/Laws/Statutes/2026/1006.1494 ; s.540.08 https://www.flsenate.gov/Laws/Statutes/2026/540.08
- Florida Department of State, General Records Schedule GS7 for Public Schools (June 2023): https://dos.fl.gov/media/706722/gs7-june-2023.pdf

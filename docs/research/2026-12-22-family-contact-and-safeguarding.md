# Who sees a family message, what happens when the teacher is away, and how a student asks for help

Checked 22 December 2026 for [#620](https://github.com/Today20092/school-os/issues/620), [#650](https://github.com/Today20092/school-os/issues/650), [#654](https://github.com/Today20092/school-os/issues/654) and the [communications map](https://github.com/Today20092/school-os/issues/398). See [ADR 0014](../adr/0014-communications.md) and [Privacy rules](../privacy.md). Every person named here is invented.

**Limits.** We read public pages only and did not sign in to ParentSquare, ClassDojo or Remind. "Not documented" means we found nothing on the vendor's public pages, not that the product cannot do it. ParentSquare's help articles need a login, so most of its behaviour is not documented here. Nothing below is legal advice. The school needs its own legal review.

## Recommendation

**One conversation holds one household.** Two guardians who live together share it. Two guardians who live apart each have their own, and neither screen mentions the other. **A restriction is a separate, explicit setting that the office turns on**, and the server checks it on every read, not only on send.

### Two guardians, one child: the default

| Case | Default | May a school change it? |
| --- | --- | --- |
| Same household, and neither is marked as living apart | Both are in the conversation. The writer can leave the other one out with a checkbox (agreed on #650) | No new setting needed |
| Separate households | One conversation each. No shared recipient list, count, name or hint. A teacher writing about the child starts one per household, as today | No. Privacy rule |
| The records disagree (same family record, but one is marked as living apart) | Treat them as separate households | No. Fails closed |
| Office turns on **No school contact** for one guardian and one child | That guardian cannot start, receive, send, open, search, be notified of or download conversations about that child, old ones included. Other people's copies stay | The school chooses who may turn it on (default: Principal and Office) and records why |
| Custody note or "may not pick up" alone | Changes nothing about messages. Teachers still see only "ask the office" | No |
| Guardian who has left the school | Cannot be written to or notified, as today (#537) | No |

Do not work out a restriction from the custody note or the pick-up flag. A pick-up limit is not a court order about records. US rules give both parents full rights [unless the school has evidence of a court order, state law or binding document that specifically revokes them](https://www.ecfr.gov/current/title-34/subtitle-A/part-99/section-99.4) (34 CFR 99.4). Florida says school records [may not be denied to either parent unless a court order specifically revokes the right](https://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0000-0099/0061/Sections/0061.13.html) (s. 61.13(2)(b)3).

Hiding a conversation in the app does not end a parent's right to inspect records. The office answers such a request from a reviewed export.

### Teacher away

- A conversation stays with the people in it. A substitute or co-teacher never inherits it.
- The message still arrives. A line by Send says when teachers usually reply (#759).
- Later (#651): the teacher or office sets "away until" with a short note. The parent sees it before sending, with **Ask the office instead**. Send no automatic reply message, so two auto-replies cannot loop.
- A teacher who has left the school: say so, block the send and offer the current teacher or office. **Today the send succeeds and the teacher is never told.**
- A teacher who moved to other classes: keep the conversation open, say they no longer teach the child and offer the new teacher.

### Student asks for help

Build on what is agreed on #654: students write to their own current teachers, never to students; grades 6 to 12 by default; guardians can read by default.

- Store on each conversation whether guardians may read it, when it starts. A later setting change applies to new conversations only.
- Separate households can each read it, read-only, without seeing each other. A restricted guardian cannot.
- Say before writing and while open: "Your parents or guardians can read this. School leaders can open it with a recorded reason."
- Say that a teacher may not see it until school hours, and what to do in danger: call 911, or the Florida abuse hotline, [1-800-962-2873](https://www.myflfamilies.com/services/abuse/abuse-hotline). The school can change this text; it cannot remove it.
- Do not present this as the protected route. That comes later with its own rules.
- A message can give a teacher reason to suspect abuse. Florida requires [any person, teachers included, to report that immediately](https://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0000-0099/0039/Sections/0039.201.html) (s. 39.201). The app does not report for them and must not suggest that replying is enough.

### What #650 needs before it ships

1. **Read the guardian link, not only the family record.** `familiesOf` and `ownThread` in [messaging.ts](../../apps/server/src/messaging.ts) check the family record, participation and whether the person has left. Neither reads `separateHousehold`, `receivesNotices` or the custody fields.
2. **Add the No school contact setting** and check it in one place used by recipient lists, start, send, history, inbox counts, search, notifications, palette, export and the office inbox (#761). No screen edits a guardian link today, so the office also needs a way to turn it on.
3. **Keep message text out of notifications.** A new-message notice is titled `New message: <subject>` ([notice-text.ts](../../apps/server/src/notice-text.ts)), and it goes to email and push. #757 makes the subject optional, taken from the first words, so the title would then carry message text. Use the sender's name only.
4. **Word the recipient line honestly.** "Amal and Ms Rivera will see this conversation." Leaving out the other guardian hides it in the app; it does not make it secret from a records request or a school leader.
5. **Offer the child's current teachers and the office, nobody else by default.** Re-check enrolment, assignment and the setting on send.

## The scenario

Noor is in grade 7. Amal Idris and Karim Idris live with Noor. Sami Haddad, Noor's other guardian, lives elsewhere. Ms Rivera teaches Noor; Mr Okafor co-teaches. Priya works in the office. On Monday Amal asks Ms Rivera about a reading plan and attaches a note. On Tuesday Ms Rivera is away. On Wednesday Noor writes, "Can I talk to you about something at lunch?" In March a court order stops Sami's school access.

## Who sees what: the design options

| | A. One per household (recommended) | B. All guardians in one | C. One "primary" guardian only |
| --- | --- | --- | --- |
| Amal's message and attachment | Amal, Karim unless unticked, Ms Rivera | Amal, Karim, Sami, Ms Rivera | Amal, Ms Rivera |
| Sami | Nothing, and no sign of it | Everything, with Amal's name and words | Nothing, and cannot write unless chosen |
| Notification | Those participants, sender's name only | Includes Sami | The primary guardian |
| Sami's download | Only Sami's own conversations | Amal's words too | Empty |
| After the order | Sami loses Sami's own conversations in the app | Past shared messages were already seen | No change unless Sami was primary |
| Fault | Teacher may write the same thing twice | Discloses across homes and cannot be undone | Denies a guardian with full rights |

## Who sees what: the recommended default

| Who | Request (message) | Attachment | Notification | Export |
| --- | --- | --- | --- | --- |
| Amal (writer) | Yes | Yes | Replies | Own download |
| Karim, same household | Yes, unless left out | Same as the message | Only if included | Only if included |
| Sami, separate household | No | No | No | Not in Sami's download |
| Sami after No school contact | No, own old ones too | No | No | Office-reviewed export only, if law requires |
| Ms Rivera | Yes | Yes | Yes, after quiet hours | No bulk export |
| Mr Okafor, substitute | No | No | No | No |
| Office | Only conversations with the office (#761) | Same | Office conversations | No |
| Principal or Office with a recorded reason | Yes, logged | Same | No | Principal's full export with a reason, logged |
| Noor's message to Ms Rivera: Noor, Ms Rivera | Yes | Yes | Both | Own download |
| Noor's message: each guardian with access | Read only, if stored as readable | Same | None (proposed) | Own download |

Household messages have no attachments today. When they do (#629), each download checks the conversation's rule again; a copied link grants nothing. The parent's own download is planned, not built.

## What the three services document

| Question | ParentSquare | ClassDojo | Remind |
| --- | --- | --- | --- |
| Two guardians | Accounts sync daily from the school's records system ([help center](https://www.parentsquare.com/resources/help-center/)). Household separation: not documented | Each has a separate account and private one-to-one chat with the teacher; up to four per child code ([parent codes](https://help.classdojo.com/hc/en-us/articles/202047699), edited 4 September 2024). A group chat can include several | Parent accounts link to the student. Household separation: not documented |
| Restricted guardian or court order | Not documented | A teacher can [disconnect a parent](https://help.classdojo.com/hc/en-us/articles/202027809) (27 April 2026). Effect on old messages or downloads, and court orders: not documented | An administrator or teacher can connect family members ([guide](https://help.remind.com/hc/en-us/articles/115000334330)); a teacher can [remove a participant](https://help.remind.com/hc/en-us/articles/203179817). But [only the parent can unlink a parent account from a student; administrators cannot](https://help.remind.com/hc/en-us/articles/9373343268877). Court orders: not documented |
| Teacher away | Phone product has [office hours and after-hours voicemail](https://www.parentsquare.com/resources/faqs/). For direct messages: not documented publicly | [Away message](https://help.classdojo.com/hc/en-us/articles/46546525483277) on every family chat (10 June 2026); [quiet hours](https://help.classdojo.com/hc/en-us/articles/207359446). Cover or handover: not documented | [Office hours](https://help.remind.com/hc/en-us/articles/204435965) warn and ask to confirm. A [co-owner](https://help.remind.com/hc/en-us/articles/203179827) has the same powers, but replies to announcements stay with the sender |
| Student asks for help | Middle and high school students [message staff](https://www.parentsquare.com/platform/studentsquare/); vendor states parents have full visibility and districts an auditable record. A support or private route: not documented | [Grades 6-12](https://help.classdojo.com/hc/en-us/articles/42702434157069) (23 October 2026), off until the district and school turn it on; student-started chats need school and teacher to allow them; grades 6-8 need a family member in the chat. Messages with students are scanned for some safety concerns. A support route: not documented | [Students 13+](https://help.remind.com/hc/en-us/articles/8187853614861) message teachers and administrators who allow replies. Guardian reading and a support route: not documented |
| Can parents read student messages? | Vendor says yes ([page](https://www.parentsquare.com/platform/studentsquare/)) | Pages differ: the [district page](https://www.classdojo.com/districts/solutions/communication/) says all are visible to families; the [privacy policy](https://www.classdojo.com/privacy/) (27 August 2026) says parents of teens may request access and are not copied | Not documented. Parents of under-13s are added to the child's classes ([COPPA](https://help.remind.com/hc/en-us/articles/211758126)) |
| Attachment | Not documented | Included in downloads on request | Not documented for transcripts |
| Notification | Instant or digest; urgent ones cannot be turned off ([privacy policy](https://www.parentsquare.com/privacy/)) | Push, muted in quiet hours; paid families can mark a message [urgent](https://help.classdojo.com/hc/en-us/articles/4411779117197), which still waits | Office hours as above. A premium [urgent message](https://help.remind.com/hc/en-us/articles/360006252139) reaches everyone, opted out or not |
| Export by a family | Not documented | Own chats, with attachments ([guide](https://help.classdojo.com/hc/en-us/articles/4410705304845), 21 October 2026). The student FAQ adds students' history for grades 10 and below | Each user can email [their history](https://help.remind.com/hc/en-us/articles/203744719); messages cannot be edited or deleted |
| Export by the school | Administrators can access accounts for safety ([privacy policy](https://www.parentsquare.com/privacy/)). Format: not documented | [Verified school leaders](https://help.classdojo.com/hc/en-us/articles/47523568504717) export staff, parent and student chats with attachments (9 October 2026); parent-to-parent excluded; deleted messages [available to them](https://help.classdojo.com/hc/en-us/articles/202927885) | Teachers export [one conversation](https://help.remind.com/hc/en-us/articles/360018462679), without announcements. District administrators get any member's history as PDF; [school administrators must request it](https://help.remind.com/hc/en-us/articles/360005997379) |

## Cost, access, privacy, hosting and failure

| | ParentSquare | ClassDojo | Remind | school-os (recommended) |
| --- | --- | --- | --- | --- |
| Cost | No price on the [packages page](https://www.parentsquare.com/platform/compare-packages/); ask for a quote | [Free for schools and districts](https://www.classdojo.com/districts/); families can pay for extras | [Chat is free; Hub is no longer for K-12 districts](https://www.remind.com/plans), which are sent to ParentSquare | No licence fee. The school pays for its server, email and SMS. #650 adds no service |
| Accessibility (vendor claim, not tested) | [WCAG 2.1 and 2.2 AA](https://www.parentsquare.com/company/accessibility/) | [Aims for WCAG 2.1 AA](https://www.classdojo.com/en-us/accessibility/) | [Guided by Section 508 and WCAG 2.1](https://www.remind.com/resources/accessibility-statement) | To verify in #650: keyboard, screen reader, phone, English and Arabic |
| Privacy | [US hosting on AWS, encrypted](https://www.parentsquare.com/platform/security-and-compliance/) | Messages [kept after account deletion](https://www.classdojo.com/privacy/) for school records | Same owner and [policy as ParentSquare](https://www.remind.com/terms/parentsquare-privacy-policy) | Stays in the school's database; AI off |
| Self-hosting | Not documented | Not documented | Not documented | Yes |
| Main failure to plan for | Wrong data in the school system syncs within 24 hours | A code shared with the wrong adult gives access until someone disconnects it | A parent link the school cannot undo | A wrong family record or a missed restriction |

### Failure cases to test

- The office records two homes as one family: each sees the other's words. Show the household on the office screen.
- The restriction is turned on while a message is being sent or a push is queued: check again at delivery. A sent email cannot be recalled.
- A phone is offline: it can keep what it already showed.
- A teacher replies about "Dad" or "Mum" in the other home: software cannot catch every mention. Review before any export.
- Quiet hours delay a worrying student message until morning: the danger text must be on screen.

## Rejected

- One conversation for all guardians of a child (option B).
- One primary guardian (option C).
- Hiding messages from a guardian because of a custody note or pick-up flag alone.
- Forwarding an absent teacher's inbox to a substitute or co-teacher.
- Letting a parent's own unlink be the only way to end access (Remind's documented behaviour).
- Scanning student messages with a model (ClassDojo scans). AI is off by default, and a scan would not replace a teacher reading.
- Read receipts between families and staff (already rejected on #757).

## Privacy and legal points for the school to review

- FERPA binds schools that [receive US Education Department funds](https://www.ecfr.gov/current/title-34/subtitle-A/part-99/section-99.1). school-os builds to it anyway ([ADR 0007](../adr/0007-privacy-defaults.md)). Florida's [s. 1002.22](https://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=1000-1099/1002/Sections/1002.22.html) covers public institutions; do not assume it covers a private school.
- A school may [ask for proof of parenthood or custody](https://studentprivacy.ed.gov/faq/case-divorce-do-both-parents-have-rights-under-ferpa). Which document, who reads it and how fast?
- Records requests: [at most 45 days, with nothing destroyed while one is open](https://www.ecfr.gov/current/title-34/subtitle-A/part-99/section-99.10).
- A record about two students may show a parent [only their own child's part](https://studentprivacy.ed.gov/faq/may-parents-or-eligible-students-be-provided-access-education-records-contain-information-more). Who redacts an export?
- At 18, a student's rights [move from the parents to the student](https://www.ecfr.gov/current/title-34/subtitle-A/part-99/section-99.5). May a parent still start messages about an adult student?
- Disclosure in an emergency needs an [articulable and significant threat](https://www.ecfr.gov/current/title-34/subtitle-A/part-99/section-99.36), and [the reason and recipient are recorded](https://www.ecfr.gov/current/title-34/subtitle-A/part-99/section-99.32).
- When the office hears of an order it has not yet seen, may it restrict at once? For how long?
- A guardian may be the subject of a student's worry. Is guardian reading right for every grade until the protected route exists?

## Decisions for the owner or school

| Decision | Who | Recommended answer |
| --- | --- | --- |
| Add No school contact, with an office screen, as part of #650 | Owner | Yes. Without it "restricted can't send" cannot be met |
| What a restriction hides | Owner; school's lawyer | All conversations about that child, old ones too. Records requests go through the office |
| Notification titles for family and student messages | Owner | Sender's name only |
| Alert guardians for each student message | Owner; school may change by setting | No alert; they can read it in the app |
| Reply to a former teacher of the child who is still staff | Owner | Allow, with a line naming the current teacher |
| Who may set a restriction | School, by permission | Principal and Office |
| Evidence needed to restrict, and review date | School | A document on file, a reason in the audit log, review each school year |
| Danger text and contacts | School | 911, Florida hotline and a named adult at school |

## Reproduce it

Today's household rule, on generated data (passed on 22 December 2026; needs `pnpm db:up`):

```sh
pnpm exec vitest run apps/server/src/communication.test.ts -t "one thread per household"
```

For the recommendation, create the scenario's people with generated records and expect the "recommended default" table. Then turn on No school contact for Sami and repeat each read: inbox, unread count, search, palette, direct link, notification and download. Each must answer as if the conversation does not exist. None of this is built yet.

## Uncertainty

- Vendor behaviour is from their pages, not from use. District and school settings can change it.
- ParentSquare's rules for separated households, teacher absence and family export may be in its login-only help. Ask the vendor before claiming it lacks them.
- Some Remind help articles date from 2021 to 2024 and may describe plans it no longer sells.
- Arabic and right-to-left support in the three services was not checked.
- Whether an unticked guardian's unseen conversation must be given on request is a legal question, not answered here.

All links were read on 22 December 2026. Dates in brackets are the last edit the vendor's help center reports.

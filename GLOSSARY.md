# Glossary

Domain terms used in school-os. Gradebook terms follow OneRoster 1.2 ([ADR 0005](docs/adr/0005-small-core-everything-else-a-module.md)).

| Term | Meaning |
|---|---|
| School map | A guide to what school records mean, how they connect and who can read them. Search adds approved local names only for records the person may see. |
| Nickname / Alias | An extra name for a person, class or group at one school. People can name themselves. A staff member who manages people approves other suggestions before they appear in search. |
| Person | One member of the school community who can have several roles, such as teacher and parent. |
| Section / Class | A class taught by one or more teachers, with a roster, room and meeting times. |
| Staff Hub channel | A space for staff discussions with rules for membership, history and posting. |
| Staff Hub topic | A conversation in a channel or between staff members. Its identity stays the same when its title changes. |
| Resolution / Decision | The outcome of a Staff Hub topic. Reopening the topic keeps the previous resolution in its history. |
| Decision source / Receipt | A message the resolver chose to support a decision. The link points to the chosen revision and appears only while the reader can still see that revision. |
| Staff Hub message | One contribution to a topic. Access to a forwarded message still depends on access to its source. |
| Category | A group of line items that counts for a set share of the grade, for example tests or homework. |
| Line item | One gradebook column. An assignment, quiz, Hifdh session, outside tool or import creates it. Teachers mostly see it as "an assignment". |
| Result | One student's score on one line item. It records its source and keeps the original if a teacher overrides it. |
| Score scale | The letter grades or levels a score maps to, set by the school. |
| School agent policy | The school's settings for AI agents: whether they may connect, which roles, which agent apps, which modules and data, and whether they may change anything. Off by default. |
| Role | What a person is to the school: student, parent, teacher or admin. It sets which modules they see. |
| Permission | One thing a person may do, such as "edit attendance" or "view balances". The server checks it on every request. |
| Ability | The name a permission has in the code and in a staff role, such as `takeAttendance` or `managePeople` (`packages/contract/src/abilities.ts`). |
| Staff role | A named list of abilities a school gives to admins. Principal, Office, Billing and Teaching assistant are the starting ones; schools add, rename and copy their own. One person can hold several, and they add up ([#285](https://github.com/Today20092/school-os/issues/285)). |
| Role scope | How far a staff role reaches for one person: the whole school, some grades or some classes. |
| Cover | A substitute's access to one class on certain days: its class list and register, never the gradebook. The office arranges it and can take it back. |
| Staff group | Staff who get the same staff roles together: a list kept by hand, all teachers, or the teachers of some grades ([#382](https://github.com/Today20092/school-os/issues/382)). Membership is worked out on each request, so leaving ends the access. |
| Student group | A group that isn't a class: reading intervention, a team, a club, a Hifdh circle. Students are its members, staff run it, one staff member owns it, and it may meet at set times. Its kind (support, activity, programme by default) is a school setting; a private kind shows who is in it only to its staff and to people who already see each student ([#483](https://github.com/Today20092/school-os/issues/483)). |
| Full access | The one staff role that can do everything, including what is added later. It can be renamed, never reduced or deleted, and someone always holds it. |
| Standard set | A list of curriculum standards a school imported, such as one subject of Florida's B.E.S.T. or its own Islamic Studies list. A school turns a set on or off ([#606](https://github.com/Today20092/school-os/issues/606)). |
| Standard | One thing students should learn, with a code, its wording and its grades, or a heading above some, such as a strand. Its permanent ID stays the same when it is reworded. |
| Heading | A current standard with other current standards under it, such as a strand. It says where a standard sits; nobody can tag work with it. |
| Retired standard | A standard that is no longer in its source's file. It is kept, never deleted, and comes back if a later file has it again. |
| Standard tag | A standard a teacher ticked on a unit or an assignment ([#607](https://github.com/Today20092/school-os/issues/607)). A unit's tags are ticked for new work started in it, and after that the two are separate. |
| Coverage | How far a class is with a standard ([#608](https://github.com/Today20092/school-os/issues/608)): assessed (on an assignment with at least one grade), taught (on a unit students can see), planned (tagged, but neither yet) or not covered (for the class's subject and grade, not tagged). The first that fits is shown. |
| CASE | The 1EdTech format states publish standards in. A CASE package holds one subject. |
| Emergency alert | An urgent message to families by text, push and email that ignores quiet hours and personal settings ([#23](https://github.com/Today20092/school-os/issues/23)). Staff see it in the app unless the school turns that off ([#734](https://github.com/Today20092/school-os/issues/734)). |
| No school contact | A setting for one guardian and one child that closes every conversation about that child to that guardian. The office sets it, with a reason; nothing else about the guardian changes ([#789](https://github.com/Today20092/school-os/issues/789)). |

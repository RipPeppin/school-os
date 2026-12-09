# Glossary

Domain terms used in school-os. Gradebook terms follow OneRoster 1.2 ([ADR 0005](docs/adr/0005-small-core-everything-else-a-module.md)).

| Term | Meaning |
|---|---|
| Category | A group of line items that counts for a set share of the grade, for example tests or homework. |
| Line item | One gradebook column. An assignment, quiz, Hifdh session, outside tool or import creates it. Teachers mostly see it as "an assignment". |
| Result | One student's score on one line item. It records its source and keeps the original if a teacher overrides it. |
| Score scale | The letter grades or levels a score maps to, set by the school. |
| School agent policy | The school's settings for AI agents: whether they may connect, which roles, which agent apps, which modules and data, and whether they may change anything. Off by default. |
| Role | What a person is to the school: student, parent, teacher or admin. It sets which modules they see. |
| Permission | One thing a person may do, such as "edit attendance" or "view balances". The server checks it on every request. |
| Permission set | A named bundle of permissions given to admins: Principal, Office or Billing. One person can hold any mix ([#26](https://github.com/Today20092/school-os/issues/26)). |
| Emergency alert | An urgent message to families by text, push and email that ignores quiet hours and personal settings ([#23](https://github.com/Today20092/school-os/issues/23)). |

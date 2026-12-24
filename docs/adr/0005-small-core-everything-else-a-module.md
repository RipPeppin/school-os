# Small core; everything else is a module

Core holds only what every school and every person needs: sign-in and accounts, people (students, families, staff), classes and enrolment, roles and permissions, notifications, the audit log and school settings. Everything else is a module a school turns on: gradebook, assignments, attendance, calendar, messaging, announcements, and later billing, Hifdh and the rest. A module a person doesn't need never shows or loads for them. Notifications are core because every module sends them. The calendar is a module that other modules add events to.

## Consequences

- Each table has one owner, and only the owner writes to it. Other modules change that data through the owner's functions or events (#8). `scripts/architecture.test.ts` enforces this for the gradebook's tables and names each exception.
- A module may read another module's table in a query, for example to join it to its own rows. Some reads must: `quizzes.ts` and `rubrics.ts` read a student's work and its posted flag in one statement, so a grade a teacher holds back is never shown between two reads. A rule about the data, such as who may see a result, still lives in one place: call the owner or `access.ts` instead of writing it again.
- Each module has a manifest listing its pages, permissions, events sent and received, and the roles that see it. Modules talk through events stored in PostgreSQL (an outbox), so none are lost.
- The gradebook is separate from assignments and uses OneRoster 1.2 words: categories, line items, results and score scales. Any module or outside tool (assignments, quizzes, Hifdh, LTI tools, imports) creates line items and sends results through one typed interface. The source module owns the item; the gradebook owns scores, weighting and final grades. Creating an assignment creates its line item; deleting it hides the line item and keeps its results until the teacher deletes them. Every result records its source, and a teacher override keeps the original (#8).

## Changed on 2026-12-24

The first version also banned reading another module's tables, and gave each module its own PostgreSQL schema and database role to stop it. The schemas and roles were never built, and the server came to read across modules where one query is simpler or safer. We dropped both: separate reads can show data from two different moments, and a role per module adds connections and migrations for one app that ships as a whole. Reconsider the roles if outside developers' modules ever run inside the server.

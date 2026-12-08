# Small core; everything else is a module

Core holds only what every school and every person needs: sign-in and accounts, people (students, families, staff), classes and enrolment, roles and permissions, notifications, the audit log and school settings. Everything else is a module a school turns on: gradebook, assignments, attendance, calendar, messaging, announcements, and later billing, Hifdh and the rest. A module a person doesn't need never shows or loads for them. Notifications are core because every module sends them. The calendar is a module that other modules add events to.

## Consequences

- Modules talk to core and to each other only through typed interfaces and events, never through each other's tables (#8).
- Each module keeps its tables in its own PostgreSQL schema and connects with its own database role, so the database itself stops one module reading another's tables, on top of the lint rules.
- Each module has a manifest listing its pages, permissions, events sent and received, and the roles that see it. Modules talk through events stored in PostgreSQL (an outbox), so none are lost.

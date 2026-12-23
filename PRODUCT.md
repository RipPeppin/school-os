# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **In the app:** students, parents and guardians, teachers, office staff and principals at small and mid-size private schools, Islamic schools first. Many are not comfortable with technology; some are young children or grandparents. They use inexpensive Chromebooks and phones.
- **On the public website:** school boards and principals deciding whether to try school-os. The first is the pilot school's board, reached through a QR code on a printed proposal. Developers get a small link. Families use the help site, not the marketing pages.

## Product Purpose

One place where a school runs its classes, grades, attendance, messages, calendar and records, so nobody has to check four tools to find out what is going on. Success: teachers enter a grade once, parents see it, families get every notice in one place, and the office gets its report without hunting. See [What we care about](docs/principles.md).

## Positioning

- **One place, not five tools.** Today the pilot school's work is split across School Pro, Google Classroom, Word and Excel files, email and WhatsApp (README "Why we are building it").
- **Free, open source, the school's own data.** AGPL-3.0; a school can run it on its own server; no fee to run it yourself. Hosting by us is optional and has one public price (`apps/site/src/data/plans.ts`).
- **Made by Muslims, as part of our faith.** Serving children, families and teachers is part of our faith, and good school software shouldn't be only for schools that can pay a lot. That is why school-os is free to run yourself and hosted at a fair, public price. We start with Islamic schools, and every school is welcome. This is a main purpose of the project, so the website says it plainly. Use the shared text in `apps/site/src/data/values.ts`. Only the owner chooses a religious quotation or phrase.
- **Built for Islamic schools too.** English and Arabic (right to left) in the app; Hifdh progress and the Islamic calendar are planned modules.
- **Built with a real school.** Shaped by one pilot school's staff, parents and students. Do not name the school publicly until it agrees.

## Operating Context

School days: attendance at the start of class, grading after school, parents checking grades and notices on phones in the evening, the office answering families. Whole classes or the whole school may sign in at once.

## Capabilities and Constraints

- Status is **alpha**; the pilot starts when the school approves it. What works today and what comes next live in [docs/features.md](docs/features.md) and [docs/roadmap.md](docs/roadmap.md); read them, do not restate them.
- Modules: a school turns on only the parts it needs.
- Fake data only in screenshots and demos; never real student, parent or staff data ([docs/privacy.md](docs/privacy.md)).
- The working name may change ([#13](https://github.com/Today20092/school-os/issues/13)); the Meadow symbol stands alone if it does.

## Brand Commitments

- Meadow identity, Sunlit Apricot palette, ink on paper, Rubik headings and Geist body: [brand/README.md](brand/README.md). Never recolour the logo.
- App colours, tokens and theme rules: [docs/design-system.md](docs/design-system.md). Each school keeps its own identity inside the app.
- Voice: plain, short English sentences (plain-writing rules); every app string in English and Arabic.
- Design ambition: modern, in the spirit of Linear, Apple and Samsung (docs/principles.md "Modern design").

## Evidence on Hand

- App screenshots on the fake school: `docs/images/screenshots/` (teacher, parent, student, principal).
- Brand assets: `brand/svg`, `brand/png`, `brand/media` (social, cover, petal backgrounds).
- Diagram of today's tool sprawl: `docs/images/why-school-os.svg`.
- **None yet:** customers, testimonials, usage numbers, benchmarks, press. Prices are decided ([#876](https://github.com/Today20092/school-os/issues/876)); hosting itself has not started. Do not invent them.

## Product Principles

1. The technology should not get in the way: every screen helps someone do the real task (learn, grade, talk with parents, run the school).
2. Easy for anyone, deep enough for experts; simple users are never slowed down by expert features.
3. Fast and light on cheap Chromebooks, phones and slow connections; download only what people need.
4. One place, but modular.
5. Free and open source, easy to host, upgrade and move.

## Accessibility & Inclusion

WCAG 2.2 AA. Users of every age and comfort level, keyboard, phone and screen reader. Right-to-left Arabic in the app.

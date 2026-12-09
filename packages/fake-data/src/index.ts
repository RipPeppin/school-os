// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { Faker, en } from "@faker-js/faker";
import { implement, ORPCError, createRouterClient } from "@orpc/server";
import { contract } from "@school-os/contract";
import { DEMO, SCHOOL_ID, addDays, generateDataset, type Dataset } from "./generate.ts";
import { letterFor, weightedPercent } from "./grading.ts";
import { type FeedEvent, toICalendar } from "./ical.ts";

// shortcut: a fixed host for feed UIDs; the real server uses the school's own domain.
const FEED_HOST = "school-os.example";

export { DEMO, TODAY, generateDataset, type Dataset } from "./generate.ts";
import type {
  AttendanceStatus,
  Audience,
  Person as NewPerson,
  Section,
  ApiClient,
  CalendarEvent,
  Board,
  BoardCard,
  BoardColumn,
  CardLabel,
  Class,
  ClassColor,
  Enrolment,
  LegacyPerson as Person,
  LegacySchool as School,
  Person as SchoolPerson,
  RecipientClass,
  Thread,
  ThreadWithPeople,
} from "@school-os/contract";

export type FakeSchool = {
  school: School;
  teacher: Person;
  people: Person[];
  classes: Class[];
  enrolments: Enrolment[];
  boards: Board[];
  columns: BoardColumn[];
  cards: BoardCard[];
};

const SUBJECTS = ["Maths", "English", "Science", "History", "Arabic", "Quran", "Art"];
const COLORS: ClassColor[] = ["blue", "teal", "green", "amber", "rose", "violet"];
const COLUMN_NAMES = ["To do", "Doing", "Waiting", "Done"];
// Staff work only (issue #31): no student names or details on cards.
const BOARDS: { name: string; cards: [title: string, labels: CardLabel[]][] }[] = [
  {
    name: "Spring open house",
    cards: [
      ["Book the hall", ["event"]],
      ["Print flyers", ["event", "urgent"]],
      ["Order refreshments", ["fundraising"]],
      ["Plan classroom tours", []],
      ["Set up sign-in table", ["admin"]],
      ["Send invitations", ["event"]],
      ["Ask for parent volunteers", []],
    ],
  },
  {
    name: "Quran competition",
    cards: [
      ["Choose judges", ["event"]],
      ["Write the scoring sheet", ["admin"]],
      ["Buy prizes", ["fundraising"]],
      ["Reserve the masjid hall", ["facilities", "urgent"]],
      ["Announce the rules", []],
    ],
  },
  {
    name: "Library move",
    cards: [
      ["Measure the new room", ["facilities"]],
      ["Pack fiction shelves", []],
      ["Hire movers", ["facilities", "urgent"]],
      ["Update the catalogue", ["admin"]],
    ],
  },
];

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Same seed and day, same school: tests and screenshots stay stable. Dates are relative to `today`. */
export function generateSchool(seed = 1, today = startOfToday()): FakeSchool {
  const faker = new Faker({ locale: [en], seed });
  const schoolId = SCHOOL_ID;
  faker.location.city(); // keeps the seeded sequence, so the rest of the school stays the same
  // The same school and teacher as the new model (generate.ts), so the shell and these screens agree.
  const school: School = { schoolId, name: "Cedar Hill Academy" };

  const person = (kind: Person["kind"]): Person => ({
    id: `per_${faker.string.alphanumeric(8)}`,
    schoolId,
    givenName: faker.person.firstName(),
    familyName: faker.person.lastName(),
    kind,
  });

  const teacher: Person = {
    ...person("staff"),
    id: DEMO.teacher,
    givenName: "Sara",
    familyName: "Mansour",
  };
  const students = Array.from({ length: 60 }, () => person("student"));
  const classes: Class[] = SUBJECTS.slice(0, 4).map((subject, i) => ({
    id: `cls_${i + 1}`,
    schoolId,
    name: `${subject} ${faker.number.int({ min: 6, max: 9 })}${faker.string.alpha({ casing: "upper" })}`,
    subject,
    room: `Room ${faker.number.int({ min: 1, max: 40 })}`,
    period: `Period ${i + 1}`,
    color: COLORS[i % COLORS.length] ?? "blue",
  }));

  // A school day at a given hour, `days` from today.
  const at = (days: number, hour: number) =>
    new Date(today.getTime() + days * 86_400_000 + hour * 3_600_000).toISOString();

  let n = 0;
  const enrolment = (classId: string, personId: string, role: Enrolment["role"]): Enrolment => ({
    id: `enr_${++n}`,
    schoolId,
    classId,
    personId,
    role,
  });

  const enrolments = classes.flatMap((c) => [
    enrolment(c.id, teacher.id, "teacher"),
    ...faker.helpers
      .arrayElements(students, { min: 12, max: 28 })
      .map((s) => enrolment(c.id, s.id, "student")),
  ]);

  const coTeachers = Array.from({ length: 2 }, () => person("staff"));
  for (const [i, c] of classes.entries())
    enrolments.push(
      enrolment(c.id, coTeachers[i % coTeachers.length]?.id ?? teacher.id, "teacher"),
    );

  // Generated last, so adding boards did not change the classes and rosters above.
  const staff = [teacher, ...Array.from({ length: 7 }, () => person("staff"))];
  const boards: Board[] = [];
  const columns: BoardColumn[] = [];
  const cards: BoardCard[] = [];
  BOARDS.forEach((b, i) => {
    const boardId = `brd_${i + 1}`;
    boards.push({ id: boardId, schoolId, name: b.name });
    const cols = COLUMN_NAMES.map((name, position) => ({
      id: `${boardId}_col_${position + 1}`,
      schoolId,
      boardId,
      name,
      position,
    }));
    columns.push(...cols);
    b.cards.forEach(([title, labels], j) => {
      const columnId = cols[j % cols.length]?.id ?? "";
      cards.push({
        id: `${boardId}_card_${j + 1}`,
        schoolId,
        boardId,
        columnId,
        position: cards.filter((c) => c.columnId === columnId).length,
        title,
        description: "",
        assigneeId: faker.helpers.maybe(() => faker.helpers.arrayElement(staff).id) ?? null,
        dueOn:
          faker.helpers.maybe(() => at(faker.number.int({ min: -4, max: 21 }), 0).slice(0, 10)) ??
          null,
        labels,
        archived: false,
      });
    });
  });

  return {
    school,
    teacher,
    people: [...staff, ...students, ...coTeachers],
    classes,
    enrolments,
    boards,
    columns,
    cards,
  };
}

/** Puts a card at `position` in `columnId` and renumbers both columns 0..n-1. Returns the moved card. */
function moveCard(cards: BoardCard[], card: BoardCard, columnId: string, position: number) {
  const inColumn = (colId: string) =>
    cards
      .filter((c) => c.columnId === colId && !c.archived && c !== card)
      .sort((a, b) => a.position - b.position);
  const from = card.columnId;
  const target = inColumn(columnId);
  target.splice(Math.min(position, target.length), 0, card);
  card.columnId = columnId;
  target.forEach((c, i) => (c.position = i));
  if (from !== columnId) inColumn(from).forEach((c, i) => (c.position = i));
  return card;
}

export type FakeContext = { viewerId: string };

/**
 * The contract answered from memory. `core` follows the viewer (View as); the older procedures
 * still answer as the fake teacher until each area moves to the new model.
 */
export function createFakeRouter(
  data: FakeSchool = generateSchool(),
  db: Dataset = generateDataset(),
) {
  const os = implement(contract).$context<FakeContext>();
  const viewer = ({ viewerId }: FakeContext) => {
    const person = db.people.find((p) => p.id === viewerId);
    if (!person) throw new ORPCError("UNAUTHORIZED");
    return person;
  };
  const childrenOf = (guardianId: string) => {
    const ids = new Set(
      db.families.filter((f) => f.guardianIds.includes(guardianId)).flatMap((f) => f.studentIds),
    );
    return db.people.filter((p) => ids.has(p.id));
  };
  // Who may see what (ADR 0007, #26). The real server enforces the same rules.
  const isAdmin = (p: NewPerson, ...perms: NewPerson["permissions"]) =>
    p.role === "admin" &&
    (p.permissions.includes("principal") || perms.some((x) => p.permissions.includes(x)));
  const personById = (id: string) => db.people.find((p) => p.id === id)!;
  const fullName = (p: NewPerson) => `${p.givenName} ${p.familyName}`;
  const teachesSection = (section: Section, personId: string) =>
    section.teacherIds.includes(personId);
  /** Can this viewer see this student's grades, work and attendance? Billing can't (#26). */
  const assertCanSeeStudent = (context: FakeContext, studentId: string) => {
    const viewing = viewer(context);
    const ok =
      (viewing.role === "student" && viewing.id === studentId) ||
      (viewing.role === "parent" && childrenOf(viewing.id).some((c) => c.id === studentId)) ||
      (viewing.role === "teacher" &&
        db.sections.some(
          (s) => teachesSection(s, viewing.id) && s.studentIds.includes(studentId),
        )) ||
      isAdmin(viewing, "office");
    if (!ok) throw new ORPCError("FORBIDDEN");
    return viewing;
  };
  /** A class the viewer teaches, or any class for the principal; the office may read but not grade (#26). */
  const sectionFor = (
    context: FakeContext,
    sectionId: string,
    action: "read" | "grade" = "read",
  ) => {
    const viewing = viewer(context);
    const section = db.sections.find((s) => s.id === sectionId);
    if (!section) throw new ORPCError("NOT_FOUND");
    const admin = action === "grade" ? isAdmin(viewing) : isAdmin(viewing, "office");
    if (!teachesSection(section, viewing.id) && !admin) throw new ORPCError("FORBIDDEN");
    return section;
  };
  /** Categories, work and results of one class. */
  const bookOf = (section: Section) => {
    const categories = db.categories.filter((c) => c.sectionId === section.id);
    const lineItems = db.lineItems
      .filter((li) => li.sectionId === section.id)
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
    const itemIds = new Set(lineItems.map((li) => li.id));
    const results = db.results.filter((r) => itemIds.has(r.lineItemId));
    return { categories, lineItems, results };
  };
  /** Students and sections an announcement or event can reach for this viewer. */
  const reach = (context: FakeContext, studentId?: string) => {
    const viewing = viewer(context);
    if (studentId) assertCanSeeStudent(context, studentId);
    const students = studentId
      ? [personById(studentId)]
      : viewing.role === "parent"
        ? childrenOf(viewing.id)
        : viewing.role === "student"
          ? [viewing]
          : [];
    const sectionIds = new Set(
      db.sections
        .filter(
          (s) =>
            teachesSection(s, viewing.id) || students.some((st) => s.studentIds.includes(st.id)),
        )
        .map((s) => s.id),
    );
    // Admins see everything school-wide, unless they ask about one student.
    return { students, sectionIds, everything: viewing.role === "admin" && !studentId };
  };
  const audienceIncludes = (audience: Audience, students: NewPerson[], sectionIds: Set<string>) => {
    if (audience.scope === "school") return true;
    if (audience.scope === "grade")
      return students.some((s) => s.gradeLevel === audience.gradeLevel);
    return sectionIds.has(audience.sectionId);
  };
  /** Calendar events this viewer sees on school dates from..to, both inclusive. */
  const eventsFor = (context: FakeContext, from: string, to: string, studentId?: string) => {
    const person = viewer(context);
    const { students, sectionIds, everything } = reach(context, studentId);
    return db.events
      .filter((e) => e.endsAt.slice(0, 10) >= from && e.startsAt.slice(0, 10) <= to)
      .filter((e) =>
        e.ownerId !== undefined
          ? e.ownerId === person.id && !studentId
          : // The office sees school and grade events, not every class test.
            (everything && e.audience.scope !== "section") ||
            audienceIncludes(e.audience, students, sectionIds),
      )
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  };
  // shortcut: a made-up host and no feed served at the link yet (#36).
  const feedTokens = new Map<string, string>();
  const feedLink = (context: FakeContext) => {
    const { id } = viewer(context);
    if (!feedTokens.has(id)) feedTokens.set(id, crypto.randomUUID().replaceAll("-", ""));
    return {
      schoolId: db.school.id,
      url: `https://calendar.school-os.example/feed/${feedTokens.get(id)}.ics`,
    };
  };

  const byId = new Map(data.people.map((p) => [p.id, p]));
  const teaches = (classId: string) =>
    data.enrolments.some(
      (e) => e.classId === classId && e.personId === data.teacher.id && e.role === "teacher",
    );

  return os.router({
    core: {
      me: os.core.me.handler(({ context }) => {
        const person = viewer(context);
        const students =
          person.role === "parent"
            ? childrenOf(person.id)
            : person.role === "student"
              ? [person]
              : [];
        return { person, school: db.school, students, today: db.today };
      }),
      viewers: os.core.viewers.handler(() =>
        Object.values(DEMO).flatMap((id) => db.people.filter((p) => p.id === id)),
      ),
      setLanguage: os.core.setLanguage.handler(({ context, input }) => {
        viewer(context).language = input.language;
        return { ok: true };
      }),
      sections: os.core.sections.handler(({ context, input }) => {
        const viewing = viewer(context);
        const { studentId } = input;
        if (studentId) {
          assertCanSeeStudent(context, studentId);
          return db.sections.filter((s) => s.studentIds.includes(studentId));
        }
        // Billing sees no class lists (docs/privacy.md).
        if (isAdmin(viewing, "office")) return db.sections;
        return db.sections.filter(
          (s) => teachesSection(s, viewing.id) || s.studentIds.includes(viewing.id),
        );
      }),
      roster: os.core.roster.handler(({ context, input }) =>
        sectionFor(context, input.sectionId)
          .studentIds.map(personById)
          .sort((a, b) => a.familyName.localeCompare(b.familyName)),
      ),
    },
    gradebook: {
      studentGrades: os.gradebook.studentGrades.handler(({ context, input }) => {
        assertCanSeeStudent(context, input.studentId);
        return db.sections
          .filter((s) => s.studentIds.includes(input.studentId))
          .map((section) => {
            const categories = db.categories.filter((c) => c.sectionId === section.id);
            const lineItems = db.lineItems.filter((li) => li.sectionId === section.id);
            const itemIds = new Set(lineItems.map((li) => li.id));
            const results = db.results.filter(
              (r) => r.studentId === input.studentId && itemIds.has(r.lineItemId),
            );
            const percent = weightedPercent(categories, lineItems, results);
            const recent = results
              .filter((r) => r.gradedAt)
              .sort((a, b) => b.gradedAt!.localeCompare(a.gradedAt!))
              .slice(0, 3)
              .map((result) => ({
                result,
                lineItem: lineItems.find((li) => li.id === result.lineItemId)!,
              }));
            return {
              section,
              teacherNames: section.teacherIds.map((id) => fullName(personById(id))),
              percent,
              letter: letterFor(percent, db.school.scoreScale),
              missingCount: results.filter((r) => r.status === "missing").length,
              recent,
            };
          });
      }),
      section: os.gradebook.section.handler(({ context, input }) => {
        const section = sectionFor(context, input.sectionId);
        const { categories, lineItems, results } = bookOf(section);
        const students = section.studentIds
          .map(personById)
          .sort((a, b) => a.familyName.localeCompare(b.familyName));
        const averages = Object.fromEntries(
          students.map((s) => [
            s.id,
            weightedPercent(
              categories,
              lineItems,
              results.filter((r) => r.studentId === s.id),
            ),
          ]),
        );
        return { section, categories, lineItems, students, results, averages };
      }),
      setResult: os.gradebook.setResult.handler(({ context, input }) => {
        const item = db.lineItems.find((li) => li.id === input.lineItemId);
        if (!item) throw new ORPCError("NOT_FOUND");
        const section = sectionFor(context, item.sectionId, "grade");
        if (!section.studentIds.includes(input.studentId)) throw new ORPCError("NOT_FOUND");
        const now = `${db.today}T${new Date().toTimeString().slice(0, 8)}`;
        let result = db.results.find(
          (r) => r.lineItemId === item.id && r.studentId === input.studentId,
        );
        if (!result) {
          result = {
            id: `${item.id}-${input.studentId}`,
            schoolId: db.school.id,
            lineItemId: item.id,
            studentId: input.studentId,
            status: "notSubmitted",
            score: null,
            submittedAt: null,
            gradedAt: null,
          };
          db.results.push(result);
        }
        result.score = input.score;
        result.status = input.status ?? (input.score === null ? result.status : "graded");
        result.gradedAt = input.score === null ? result.gradedAt : now;
        return result;
      }),
      trend: os.gradebook.trend.handler(({ context, input }) => {
        assertCanSeeStudent(context, input.studentId);
        return db.sections
          .filter((s) => s.studentIds.includes(input.studentId))
          .map((section) => {
            const { categories, lineItems, results } = bookOf(section);
            const own = results.filter((r) => r.studentId === input.studentId);
            // Missing work counts from its due date; graded work from when it was graded.
            const dateOf = (r: (typeof own)[number]) =>
              r.status === "missing"
                ? lineItems.find((li) => li.id === r.lineItemId)!.dueAt.slice(0, 10)
                : r.gradedAt?.slice(0, 10);
            const dates = [
              ...new Set(own.map(dateOf).filter((d): d is string => Boolean(d))),
            ].sort();
            const points = dates.flatMap((date) => {
              const p = weightedPercent(
                categories,
                lineItems,
                own.filter((r) => (dateOf(r) ?? "9999") <= date),
              );
              return p === null ? [] : [{ date, percent: p }];
            });
            return { sectionId: section.id, points };
          });
      }),
      glance: os.gradebook.glance.handler(({ context, input }) => {
        const section = sectionFor(context, input.sectionId);
        const { categories, lineItems, results } = bookOf(section);
        const perStudent = section.studentIds.map((id) => {
          const own = results.filter((r) => r.studentId === id);
          return {
            student: personById(id),
            percent: weightedPercent(categories, lineItems, own),
            missing: own.filter((r) => r.status === "missing").length,
          };
        });
        const distribution = db.school.scoreScale.map(({ label }) => ({
          letter: label,
          count: perStudent.filter((s) => letterFor(s.percent, db.school.scoreScale) === label)
            .length,
        }));
        const struggling = perStudent
          .filter((s) => (s.percent !== null && s.percent < 75) || s.missing >= 2)
          .sort((a, b) => (a.percent ?? 100) - (b.percent ?? 100));
        const hardest = lineItems
          .flatMap((lineItem) => {
            const scored = results.filter((r) => r.lineItemId === lineItem.id && r.score !== null);
            if (scored.length === 0) return [];
            const total = scored.reduce((n, r) => n + r.score!, 0);
            return [
              { lineItem, averagePercent: (total / scored.length / lineItem.pointsPossible) * 100 },
            ];
          })
          .sort((a, b) => a.averagePercent - b.averagePercent)
          .slice(0, 3)
          .map((x) => ({ ...x, averagePercent: Math.round(x.averagePercent) }));
        const missingByItem = lineItems
          .map((lineItem) => ({
            lineItem,
            missing: results.filter((r) => r.lineItemId === lineItem.id && r.status === "missing")
              .length,
          }))
          .filter((x) => x.missing > 0)
          .sort((a, b) => b.missing - a.missing);
        return { section, distribution, struggling, hardest, missingByItem };
      }),
    },
    assignments: {
      todo: os.assignments.todo.handler(({ context, input }) => {
        assertCanSeeStudent(context, input.studentId);
        const horizon = addDays(db.today, 14);
        return db.results
          .filter((r) => r.studentId === input.studentId)
          .map((result) => {
            const lineItem = db.lineItems.find((li) => li.id === result.lineItemId)!;
            const section = db.sections.find((s) => s.id === lineItem.sectionId)!;
            const due = lineItem.dueAt.slice(0, 10);
            const turnedIn = result.status !== "notSubmitted" && result.status !== "missing";
            const state = turnedIn
              ? "done"
              : due < db.today
                ? "overdue"
                : due === db.today
                  ? "dueToday"
                  : "upcoming";
            return { lineItem, section, result, state } as const;
          })
          .filter((t) =>
            t.state === "overdue"
              ? t.result.status === "missing"
              : t.lineItem.dueAt.slice(0, 10) >= db.today &&
                t.lineItem.dueAt.slice(0, 10) <= horizon,
          )
          .sort((a, b) => a.lineItem.dueAt.localeCompare(b.lineItem.dueAt));
      }),
      toGrade: os.assignments.toGrade.handler(({ context }) => {
        const viewing = viewer(context);
        return db.sections
          .filter((s) => teachesSection(s, viewing.id))
          .flatMap((section) =>
            db.lineItems
              .filter((li) => li.sectionId === section.id)
              .map((lineItem) => ({
                lineItem,
                section,
                waiting: db.results.filter(
                  (r) =>
                    r.lineItemId === lineItem.id &&
                    r.status === "submitted" &&
                    lineItem.dueAt.slice(0, 10) <= db.today,
                ).length,
              })),
          )
          .filter((x) => x.waiting > 0)
          .sort((a, b) => a.lineItem.dueAt.localeCompare(b.lineItem.dueAt));
      }),
    },
    attendance: {
      forStudent: os.attendance.forStudent.handler(({ context, input }) => {
        assertCanSeeStudent(context, input.studentId);
        const records = db.attendance
          .filter((a) => a.studentId === input.studentId && a.sectionId === null)
          .sort((a, b) => b.date.localeCompare(a.date));
        const summary: Record<AttendanceStatus, number> = {
          present: 0,
          absent: 0,
          tardy: 0,
          excused: 0,
        };
        for (const r of records) summary[r.status]++;
        return { records, summary };
      }),
      sectionToday: os.attendance.sectionToday.handler(({ context, input }) => {
        const section = sectionFor(context, input.sectionId);
        const taken = db.attendance.filter(
          (a) => a.sectionId === section.id && a.date === db.today,
        );
        return {
          date: db.today,
          taken: taken.length > 0,
          entries: section.studentIds.map((id) => ({
            student: personById(id),
            status: taken.find((a) => a.studentId === id)?.status ?? null,
          })),
        };
      }),
      take: os.attendance.take.handler(({ context, input }) => {
        const section = sectionFor(context, input.sectionId);
        for (const entry of input.entries) {
          if (!section.studentIds.includes(entry.studentId)) throw new ORPCError("FORBIDDEN");
        }
        for (const entry of input.entries) {
          const id = `att-${entry.studentId}-${section.id}-${db.today}`;
          db.attendance = db.attendance.filter((a) => a.id !== id);
          db.attendance.push({
            id,
            schoolId: db.school.id,
            studentId: entry.studentId,
            date: db.today,
            sectionId: section.id,
            status: entry.status,
          });
        }
        return { saved: input.entries.length };
      }),
      absencesToday: os.attendance.absencesToday.handler(({ context }) => {
        if (!isAdmin(viewer(context), "office")) throw new ORPCError("FORBIDDEN");
        return db.attendance
          .filter((a) => a.date === db.today && a.sectionId === null && a.status !== "present")
          .map((record) => ({
            record,
            student: personById(record.studentId),
            guardians: db.families
              .filter((f) => f.studentIds.includes(record.studentId))
              .flatMap((f) => f.guardianIds.map(personById)),
          }))
          .sort((a, b) => Number(Boolean(a.record.reason)) - Number(Boolean(b.record.reason)));
      }),
    },
    announcements: {
      list: os.announcements.list.handler(({ context, input }) => {
        const { students, sectionIds, everything } = reach(context, input.studentId);
        return db.announcements
          .filter((a) => everything || audienceIncludes(a.audience, students, sectionIds))
          .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
      }),
    },
    school: { current: os.school.current.handler(() => data.school) },
    people: {
      me: os.people.me.handler(() => data.teacher),
      staff: os.people.staff.handler(() =>
        data.people
          .filter((p) => p.kind === "staff")
          .sort((a, b) => a.familyName.localeCompare(b.familyName)),
      ),
    },
    projects: {
      boards: {
        list: os.projects.boards.list.handler(() =>
          data.boards.map((b) => ({
            ...b,
            openCards: data.cards.filter((c) => c.boardId === b.id && !c.archived).length,
          })),
        ),
        get: os.projects.boards.get.handler(({ input }) => {
          const board = data.boards.find((b) => b.id === input.boardId);
          if (!board) throw new ORPCError("NOT_FOUND");
          const byPosition = (a: { position: number }, b: { position: number }) =>
            a.position - b.position;
          return {
            board: { ...board },
            columns: data.columns
              .filter((c) => c.boardId === board.id)
              .sort(byPosition)
              .map((c) => ({ ...c })),
            cards: data.cards
              .filter((c) => c.boardId === board.id && !c.archived)
              .sort(byPosition)
              .map((c) => ({ ...c, labels: [...c.labels] })),
          };
        }),
        create: os.projects.boards.create.handler(({ input }) => {
          const board: Board = {
            id: `brd_${data.boards.length + 1}`,
            schoolId: data.school.schoolId,
            name: input.name,
          };
          data.boards.push(board);
          COLUMN_NAMES.forEach((name, position) =>
            data.columns.push({
              id: `${board.id}_col_${position + 1}`,
              schoolId: board.schoolId,
              boardId: board.id,
              name,
              position,
            }),
          );
          return { ...board };
        }),
      },
      columns: {
        update: os.projects.columns.update.handler(({ input }) => {
          const column = data.columns.find((c) => c.id === input.columnId);
          if (!column) throw new ORPCError("NOT_FOUND");
          column.name = input.name;
          return { ...column };
        }),
      },
      cards: {
        create: os.projects.cards.create.handler(({ input }) => {
          const { columnId, ...fields } = input;
          const column = data.columns.find((c) => c.id === columnId);
          if (!column) throw new ORPCError("NOT_FOUND");
          const card: BoardCard = {
            ...fields,
            id: `card_${data.cards.length + 1}_${Date.now().toString(36)}`,
            schoolId: column.schoolId,
            boardId: column.boardId,
            columnId,
            position: data.cards.filter((c) => c.columnId === columnId && !c.archived).length,
            archived: false,
          };
          data.cards.push(card);
          return { ...card };
        }),
        update: os.projects.cards.update.handler(({ input }) => {
          const { cardId, ...fields } = input;
          const card = data.cards.find((c) => c.id === cardId);
          if (!card) throw new ORPCError("NOT_FOUND");
          const wasArchived = card.archived;
          Object.assign(card, fields);
          // Close the gap an archived card leaves, so positions stay 0..n-1.
          if (card.archived && !wasArchived)
            data.cards
              .filter((c) => c.columnId === card.columnId && !c.archived)
              .sort((a, b) => a.position - b.position)
              .forEach((c, i) => (c.position = i));
          if (!card.archived && wasArchived)
            card.position = data.cards.filter(
              (c) => c.columnId === card.columnId && !c.archived && c !== card,
            ).length;
          return { ...card };
        }),
        move: os.projects.cards.move.handler(({ input }) => {
          const card = data.cards.find((c) => c.id === input.cardId && !c.archived);
          const column = data.columns.find((c) => c.id === input.columnId);
          // A card only moves within its own board.
          if (!card || !column || column.boardId !== card.boardId) throw new ORPCError("NOT_FOUND");
          return { ...moveCard(data.cards, card, column.id, input.position) };
        }),
      },
    },
    classes: {
      mine: os.classes.mine.handler(() => data.classes.filter((c) => teaches(c.id))),
    },
    calendar: {
      events: os.calendar.events.handler(({ context, input }) =>
        eventsFor(context, input.from, input.to, input.studentId),
      ),
      sections: os.calendar.sections.handler(({ context }) => {
        const { students, sectionIds } = reach(context);
        const sections = db.sections.filter((s) => sectionIds.has(s.id));
        return sections.map((s) => ({
          id: s.id,
          courseName: s.courseName,
          gradeLevel: s.gradeLevel,
          studentIds: students.filter((st) => s.studentIds.includes(st.id)).map((st) => st.id),
        }));
      }),
      createPersonal: os.calendar.createPersonal.handler(({ context, input }) => {
        const startsAt = `${input.date}T${input.time ?? "00:00"}:00`;
        const event: CalendarEvent = {
          id: `event-personal-${crypto.randomUUID()}`,
          schoolId: db.school.id,
          title: input.title,
          startsAt,
          endsAt: input.time ? startsAt : `${input.date}T23:59:00`,
          allDay: !input.time,
          audience: { scope: "school" },
          kind: "personal",
          ownerId: viewer(context).id,
        };
        db.events.push(event);
        return event;
      }),
      feed: os.calendar.feed.handler(({ context, input }) => {
        const person = viewer(context);
        const from = addDays(db.today, -30);
        const to = addDays(db.today, 365);
        const toFeed = (e: CalendarEvent, title = e.title): FeedEvent => ({
          id: e.id,
          title,
          start: e.startsAt,
          end: e.endsAt,
          allDay: e.allDay,
        });
        const build = (name: string, filename: string, events: FeedEvent[]) => ({
          name,
          filename,
          ics: toICalendar({
            name,
            host: FEED_HOST,
            timeZone: db.school.timeZone,
            stamp: `${db.today}T${new Date().toTimeString().slice(0, 8)}`,
            events,
          }),
        });
        const inRange = (e: CalendarEvent) =>
          e.endsAt.slice(0, 10) >= from && e.startsAt.slice(0, 10) <= to;

        if (input.scope === "public") {
          // shortcut: school-wide events count as public until admins can mark events public (#36).
          const events = db.events.filter(
            (e) => !e.ownerId && e.audience.scope === "school" && inRange(e),
          );
          return build(
            db.school.name,
            "school-events.ics",
            events.map((e) => toFeed(e)),
          );
        }

        const { students, sectionIds } = reach(context);
        const sections = db.sections.filter((s) => sectionIds.has(s.id));
        if (input.scope === "section") {
          const section = db.sections.find((s) => s.id === input.sectionId);
          if (!section) throw new ORPCError("NOT_FOUND");
          if (!sections.includes(section)) throw new ORPCError("FORBIDDEN");
          const events = db.events.filter(
            (e) =>
              e.audience.scope === "section" && e.audience.sectionId === section.id && inRange(e),
          );
          return build(
            section.courseName,
            `${section.id}.ics`,
            events.map((e) => toFeed(e)),
          );
        }

        // A parent's feed names the child on each class date; no grades, no notes.
        const events = eventsFor(context, from, to).flatMap((e) => {
          const a = e.audience;
          const section =
            a.scope === "section" ? sections.find((s) => s.id === a.sectionId) : undefined;
          if (person.role !== "parent" || !section) return [toFeed(e)];
          return students
            .filter((st) => section.studentIds.includes(st.id))
            .map((st) => ({ ...toFeed(e, `${st.givenName}: ${e.title}`), id: `${e.id}-${st.id}` }));
        });
        return build(
          `${db.school.shortName}: ${person.givenName} ${person.familyName}`,
          "my-school-calendar.ics",
          events,
        );
      }),
      feedLink: os.calendar.feedLink.handler(({ context }) => feedLink(context)),
      resetFeed: os.calendar.resetFeed.handler(({ context }) => {
        feedTokens.delete(viewer(context).id);
        return feedLink(context);
      }),
    },
    messaging: {
      threads: os.messaging.threads.handler(({ context }) => {
        const me = viewer(context);
        return db.threads
          .filter((t) => t.participantIds.includes(me.id))
          .sort((a, b) => b.messages.at(-1)!.sentAt.localeCompare(a.messages.at(-1)!.sentAt))
          .map((t) => threadView(t, me.id));
      }),
      recipients: os.messaging.recipients.handler(({ context }) => recipients(viewer(context))),
      start: os.messaging.start.handler(({ context, input }) => {
        const me = viewer(context);
        const section = recipients(me).find((r) => r.section.id === input.sectionId);
        const allowed = new Set(section?.students.map((s) => s.student.id));
        if (!section || !input.studentIds.every((id) => allowed.has(id)))
          throw new ORPCError("FORBIDDEN");
        // One conversation per family, so families never see each other. A child with two homes has two.
        const chosen = new Set(input.studentIds);
        return db.families
          .filter((f) => f.guardianIds.length > 0 && f.studentIds.some((id) => chosen.has(id)))
          .map((f) => {
            const thread: Thread = {
              id: `thread-${crypto.randomUUID()}`,
              schoolId: db.school.id,
              subject: input.subject,
              participantIds: [me.id, ...f.guardianIds],
              studentId: f.studentIds.find((id) => chosen.has(id)),
              sectionId: input.sectionId,
              messages: [],
              readAt: {},
              starredBy: [],
              archivedBy: [],
            };
            post(thread, me.id, input.body);
            db.threads.push(thread);
            return threadView(thread, me.id);
          });
      }),
      send: os.messaging.send.handler(({ context, input }) => {
        const me = viewer(context);
        const thread = ownThread(input.threadId, me.id);
        post(thread, me.id, input.body);
        return threadView(thread, me.id);
      }),
      update: os.messaging.update.handler(({ context, input }) => {
        const me = viewer(context);
        const thread = ownThread(input.threadId, me.id);
        if (input.unread !== undefined)
          thread.readAt[me.id] = input.unread ? "" : thread.messages.at(-1)!.sentAt;
        thread.starredBy = toggle(thread.starredBy, me.id, input.starred);
        thread.archivedBy = toggle(thread.archivedBy, me.id, input.archived);
        return threadView(thread, me.id);
      }),
    },
  });

  /** Someone else's thread answers NOT_FOUND, the same as a missing one, so IDs reveal nothing. */
  function ownThread(threadId: string, personId: string) {
    const thread = db.threads.find((t) => t.id === threadId);
    if (!thread?.participantIds.includes(personId)) throw new ORPCError("NOT_FOUND");
    return thread;
  }

  function threadView(t: Thread, personId: string): ThreadWithPeople {
    const { starredBy, archivedBy, ...rest } = t;
    return {
      ...rest,
      participants: t.participantIds.flatMap((id) => db.people.find((p) => p.id === id) ?? []),
      sectionName: db.sections.find((s) => s.id === t.sectionId)?.courseName,
      unread: isUnread(t, personId),
      starred: starredBy.includes(personId),
      archived: archivedBy.includes(personId),
    };
  }

  /** A new message brings the thread back to everyone's inbox. */
  function post(thread: Thread, authorId: string, body: string) {
    const sentAt = `${db.today}T${new Date().toTimeString().slice(0, 8)}`;
    thread.messages.push({ id: `${thread.id}-m${thread.messages.length}`, authorId, body, sentAt });
    thread.readAt[authorId] = sentAt;
    thread.archivedBy = [];
  }

  /**
   * Classes a person may write about: a teacher their own, the principal and office every class.
   * Parents and students reply only. Families are reached through their child.
   */
  function recipients(person: SchoolPerson): RecipientClass[] {
    const all = person.role === "admin" && person.permissions.some((p) => p !== "billing");
    if (person.role !== "teacher" && !all) return [];
    const guardiansOf = (studentId: string) =>
      db.families
        .filter((f) => f.studentIds.includes(studentId))
        .flatMap((f) => f.guardianIds)
        .flatMap((id) => db.people.find((p) => p.id === id) ?? []);
    return db.sections
      .filter((s) => all || s.teacherIds.includes(person.id))
      .map((s) => ({
        section: { id: s.id, courseName: s.courseName },
        students: s.studentIds
          .flatMap((id) => db.people.find((p) => p.id === id) ?? [])
          .map((student) => ({ student, guardians: guardiansOf(student.id) }))
          .filter((r) => r.guardians.length > 0)
          .sort((a, b) => a.student.familyName.localeCompare(b.student.familyName)),
      }));
  }
}

/** Unread when someone else wrote since the person last opened it, or they marked it unread. */
export function isUnread(thread: Pick<Thread, "messages" | "readAt">, personId: string) {
  const last = thread.messages.at(-1);
  if (!last) return false;
  const read = thread.readAt[personId];
  return read === undefined ? last.authorId !== personId : read < last.sentAt;
}

function toggle(ids: string[], id: string, on: boolean | undefined) {
  if (on === undefined) return ids;
  return on ? [...new Set([...ids, id])] : ids.filter((x) => x !== id);
}

/**
 * A client that answers the contract in the browser. `getViewerId` is read on every call,
 * so the View as switch takes effect at once. Default: the demo teacher.
 */
export function createFakeClient(
  options: { data?: FakeSchool; getViewerId?: () => string | undefined } = {},
): ApiClient {
  return createRouterClient(createFakeRouter(options.data), {
    context: () => ({ viewerId: options.getViewerId?.() ?? DEMO.teacher }),
  });
}

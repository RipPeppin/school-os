// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { Faker, en } from "@faker-js/faker";
import { implement, ORPCError, createRouterClient } from "@orpc/server";
import { contract } from "@school-os/contract";
import { DEMO, SCHOOL_ID, addDays, generateDataset, type Dataset } from "./generate.ts";
import { letterFor, weightedPercent } from "./grading.ts";

export { DEMO, TODAY, generateDataset, type Dataset } from "./generate.ts";
import type {
  AttendanceStatus,
  Audience,
  Person as NewPerson,
  Section,
  ApiClient,
  LegacyCalendarEvent as CalendarEvent,
  Board,
  BoardCard,
  BoardColumn,
  CardLabel,
  Class,
  ClassColor,
  Conversation,
  Enrolment,
  LegacyPerson as Person,
  LegacySchool as School,
  LegacyMessage as Message,
  Recipient,
} from "@school-os/contract";

export type FakeSchool = {
  school: School;
  teacher: Person;
  people: Person[];
  classes: Class[];
  enrolments: Enrolment[];
  /** Calendar events; personal events are added here at run time. */
  events: CalendarEvent[];
  feedToken: string;
  guardianships: { guardianId: string; studentId: string }[];
  conversations: StoredConversation[];
  messages: Message[];
  boards: Board[];
  columns: BoardColumn[];
  cards: BoardCard[];
};

const SUBJECTS = ["Maths", "English", "Science", "History", "Arabic", "Quran", "Art"];
const COLORS: ClassColor[] = ["blue", "teal", "green", "amber", "rose", "violet"];
const TASKS = ["Homework", "Quiz", "Essay", "Worksheet", "Project draft", "Lab report"];
const EVENTS = ["Unit test", "Field trip", "Guest speaker", "Presentations", "Review day"];
const HOLIDAYS = [
  "No school: staff training",
  "Early dismissal",
  "Open house",
  "No school: holiday",
];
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
  // Like `at`, but a Saturday or Sunday moves to the Monday after.
  const onSchoolDay = (days: number, hour: number) => {
    const dow = (today.getDay() + days) % 7;
    const n = (dow + 7) % 7;
    return at(days + (n === 6 ? 2 : n === 0 ? 1 : 0), hour);
  };

  const upcoming = classes
    .map((c, i) => ({
      id: `evt_${c.id}`,
      schoolId,
      classId: c.id,
      title: faker.helpers.arrayElement(EVENTS),
      startsAt: onSchoolDay(i + 1, 8 + i),
    }))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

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

  // After enrolments, so adding events does not reshuffle the seeded rosters.
  const days = (from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, k) => from + k);
  const events: CalendarEvent[] = [
    // The dashboard's "Coming up" items are class events on the calendar too.
    ...upcoming.map((e) => ({ ...e, kind: "class" as const, allDay: false })),
    // A weekly due date per class over roughly three months around today.
    ...classes.flatMap((c, i) =>
      days(-5, 8).map((w) => ({
        id: `cal_asg_${c.id}_${w}`,
        schoolId,
        kind: "assignment" as const,
        classId: c.id,
        title: `${faker.helpers.arrayElement(TASKS)} due`,
        startsAt: onSchoolDay(w * 7 + i, 15),
        allDay: false,
      })),
    ),
    // One busy day, so month view shows "+N more".
    ...classes.map((c) => ({
      id: `cal_review_${c.id}`,
      schoolId,
      kind: "class" as const,
      classId: c.id,
      title: `${c.subject} review`,
      startsAt: onSchoolDay(4, 9),
      allDay: false,
    })),
    ...days(-2, 3).map((m) => ({
      id: `cal_sch_${m}`,
      schoolId,
      kind: "school" as const,
      title: faker.helpers.arrayElement(HOLIDAYS),
      startsAt: onSchoolDay(m * 13 + 6, 0),
      allDay: true,
    })),
  ].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  // Generated after everything above, so adding messages left the older fake data unchanged.
  // shortcut: each student has their own guardians (no siblings); model households when families get a record.
  const guardianships = students.flatMap((s) =>
    Array.from({ length: faker.number.int({ min: 1, max: 2 }) }, () => {
      const g = { ...person("guardian"), familyName: s.familyName };
      return { guardian: g, studentId: s.id };
    }),
  );
  const guardians = guardianships.map((x) => x.guardian);
  const coTeachers = Array.from({ length: 2 }, () => person("staff"));
  for (const [i, c] of classes.entries())
    enrolments.push(
      enrolment(c.id, coTeachers[i % coTeachers.length]?.id ?? teacher.id, "teacher"),
    );

  const conversations: StoredConversation[] = [];
  const messages: Message[] = [];
  for (let i = 0; i < 14; i++) {
    const c = classes[i % classes.length] ?? classes[0];
    if (!c) break;
    const inClass = enrolments.filter((e) => e.classId === c.id && e.role === "student");
    const studentId = faker.helpers.arrayElement(inClass).personId;
    const kind = i % 7 === 3 ? "staff" : i % 3 === 2 ? "student" : "guardian";
    const others =
      kind === "staff"
        ? [coTeachers[i % coTeachers.length]?.id ?? teacher.id]
        : kind === "student"
          ? [studentId]
          : guardianships.filter((x) => x.studentId === studentId).map((x) => x.guardian.id);
    // Some threads start with the teacher and have no answer yet, so Sent has something in it.
    const teacherFirst = i % 4 === 1 && kind !== "staff";
    const [subject, ...lines] = teacherFirst
      ? OPENERS[kind === "student" ? "student" : "guardian"]
      : faker.helpers.arrayElement(THREADS[kind]);
    const conversationId = `cnv_${i + 1}`;
    const count = teacherFirst ? 1 : faker.number.int({ min: 1, max: lines.length });
    lines.slice(0, count).forEach((body, j) => {
      const byTeacher = teacherFirst || j % 2 === 1;
      messages.push({
        id: `msg_${i + 1}_${j + 1}`,
        schoolId,
        conversationId,
        authorId: byTeacher ? teacher.id : (others[0] ?? teacher.id),
        body,
        sentAt: at(-1 - i * 0.6, j * 1.5 - 4),
      });
    });
    const lastByTeacher = messages.at(-1)?.authorId === teacher.id;
    conversations.push({
      id: conversationId,
      schoolId,
      classId: c.id,
      subject: subject ?? "Message",
      participantIds: [teacher.id, ...others],
      unreadFor: !lastByTeacher && i % 3 !== 1 ? [teacher.id] : [],
      starredBy: i === 2 || i === 6 ? [teacher.id] : [],
      archivedBy: i >= 12 ? [teacher.id] : [],
    });
  }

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
    people: [...staff, ...students, ...guardians, ...coTeachers],
    classes,
    enrolments,
    events,
    feedToken: faker.string.alphanumeric(32),
    guardianships: guardianships.map((x) => ({
      guardianId: x.guardian.id,
      studentId: x.studentId,
    })),
    conversations,
    messages,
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

/** Lines are subject, then the messages in turn: the other person first, then the teacher. */
const THREADS: Record<"guardian" | "student" | "staff", string[][]> = {
  guardian: [
    [
      "Missed homework this week",
      "Hi, my child was ill on Tuesday and missed the homework. Could they hand it in on Monday?",
      "Of course. Monday is fine, and I hope they feel better soon.",
      "Thank you, that's very kind.",
    ],
    [
      "Question about the field trip",
      "Is there anything my child needs to bring for the trip on Thursday?",
      "A packed lunch, a water bottle and a coat. We'll be back by 3.",
      "Great, thanks for letting me know.",
    ],
    [
      "Reading at home",
      "Do you have any suggestions for books we could read together at home?",
      "Yes! I'll send a short list home on Friday. Anything they enjoy reading is a good start.",
    ],
    [
      "Pick-up time on Friday",
      "We have an appointment on Friday. Could I collect my child at 1:30?",
      "That's fine. Please let the office know as well so they can sign them out.",
      "Will do, thank you.",
    ],
  ],
  student: [
    [
      "Help with the worksheet",
      "I don't understand question 4 on the worksheet. Can you explain it again?",
      "Sure. Come and see me at the start of class tomorrow and we'll go through it together.",
    ],
    [
      "Project deadline",
      "Can I have one more day for the project? I'm almost finished.",
      "Yes, you can hand it in on Wednesday. Good work keeping at it.",
      "Thank you!",
    ],
  ],
  staff: [
    [
      "Cover for Thursday",
      "I can take your class on Thursday period 3. Is there anything I should know?",
      "Thank you! The plan is on my desk. They're starting the new unit.",
    ],
    [
      "Shared marking",
      "Shall we split the marking for the last quiz? I can take the second half of the list.",
      "That works. I'll do the first half by Friday.",
    ],
  ],
};

const OPENERS = {
  guardian: [
    "A good week",
    "Just a quick note to say your child has worked really hard this week. Thank you for your support at home.",
  ],
  student: [
    "Your last essay",
    "I enjoyed reading your last essay. Have a look at my comments before you start the next one.",
  ],
};

type StoredConversation = {
  id: string;
  schoolId: string;
  classId: string;
  subject: string;
  participantIds: string[];
  /** Per-person state: who hasn't read the latest message, who starred it, who archived it. */
  unreadFor: string[];
  starredBy: string[];
  archivedBy: string[];
};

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
  const sectionFor = (context: FakeContext, sectionId: string) => {
    const viewing = viewer(context);
    const section = db.sections.find((s) => s.id === sectionId);
    if (!section) throw new ORPCError("NOT_FOUND");
    if (!teachesSection(section, viewing.id) && !isAdmin(viewing, "office"))
      throw new ORPCError("FORBIDDEN");
    return section;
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

  const me = data.teacher.id;
  const byId = new Map(data.people.map((p) => [p.id, p]));
  const teaches = (classId: string) =>
    data.enrolments.some(
      (e) => e.classId === classId && e.personId === data.teacher.id && e.role === "teacher",
    );

  // shortcut: a made-up host and no real feed yet (#36).
  const feed = () => ({
    schoolId: data.school.schoolId,
    url: `https://calendar.school-os.example/feed/${data.feedToken}.ics`,
  });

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
        if (viewing.role === "admin") return db.sections;
        return db.sections.filter(
          (s) => teachesSection(s, viewing.id) || s.studentIds.includes(viewing.id),
        );
      }),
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
    messaging: {
      threads: os.messaging.threads.handler(({ context }) => {
        const viewing = viewer(context);
        return db.threads
          .filter((t) => t.participantIds.includes(viewing.id))
          .sort((a, b) => b.messages.at(-1)!.sentAt.localeCompare(a.messages.at(-1)!.sentAt))
          .map((t) => ({ ...t, participants: t.participantIds.map(personById) }));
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
      roster: os.classes.roster.handler(({ input }) => {
        const cls = data.classes.find((c) => c.id === input.classId);
        // Same answer for "missing" and "not yours", so ids can't be probed.
        if (!cls || !teaches(cls.id)) throw new ORPCError("NOT_FOUND");
        const students = data.enrolments
          .filter((e) => e.classId === cls.id && e.role === "student")
          .flatMap((e) => {
            const p = byId.get(e.personId);
            return p ? [{ enrolment: e, person: p }] : [];
          })
          .sort((a, b) => a.person.familyName.localeCompare(b.person.familyName));
        return { class: cls, students };
      }),
    },
    calendar: {
      // shortcut: one signed-in person, so every personal event is theirs; filter by owner once there are real accounts.
      events: os.calendar.events.handler(({ context, input }) => {
        const { students, sectionIds, everything } = reach(context, input.studentId);
        return db.events
          .filter((e) => e.endsAt.slice(0, 10) >= input.from && e.startsAt.slice(0, 10) <= input.to)
          .filter(
            (e) =>
              // The office sees school and grade events, not every class test.
              (everything && e.audience.scope !== "section") ||
              audienceIncludes(e.audience, students, sectionIds),
          )
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
      }),
      legacyEvents: os.calendar.legacyEvents.handler(({ input }) =>
        data.events.filter(
          (e) =>
            e.startsAt >= input.from &&
            e.startsAt < input.to &&
            (e.classId === undefined || teaches(e.classId)),
        ),
      ),
      createPersonal: os.calendar.createPersonal.handler(({ input }) => {
        const event: CalendarEvent = {
          id: `cal_per_${crypto.randomUUID()}`,
          schoolId: data.school.schoolId,
          kind: "personal",
          ...input,
        };
        const at = data.events.findIndex((e) => e.startsAt > event.startsAt);
        data.events.splice(at === -1 ? data.events.length : at, 0, event);
        return event;
      }),
      feed: os.calendar.feed.handler(() => feed()),
      resetFeed: os.calendar.resetFeed.handler(() => {
        data.feedToken = crypto.randomUUID().replaceAll("-", "");
        return feed();
      }),
    },
    messages: {
      list: os.messages.list.handler(({ input }) => {
        const q = input.q?.toLowerCase();
        return mine()
          .map(view)
          .filter((c) => {
            const sent = data.messages.some((m) => m.conversationId === c.id && m.authorId === me);
            const inFolder = {
              inbox: !c.archived,
              unread: c.unread && !c.archived,
              starred: c.starred,
              sent,
              archived: c.archived,
            }[input.folder];
            return inFolder && (!input.classId || c.classId === input.classId);
          })
          .filter(
            (c) =>
              !q ||
              [
                c.subject,
                ...c.participants.map((p) => `${p.givenName} ${p.familyName}`),
                ...data.messages.filter((m) => m.conversationId === c.id).map((m) => m.body),
              ].some((s) => s.toLowerCase().includes(q)),
          )
          .sort((a, b) => b.lastMessage.sentAt.localeCompare(a.lastMessage.sentAt));
      }),
      unreadCount: os.messages.unreadCount.handler(() => ({
        count: mine().filter((c) => c.unreadFor.includes(me) && !c.archivedBy.includes(me)).length,
      })),
      get: os.messages.get.handler(({ input }) => {
        const c = find(input.conversationId);
        return {
          conversation: view(c),
          messages: data.messages.filter((m) => m.conversationId === c.id),
        };
      }),
      recipients: os.messages.recipients.handler(({ input }) => recipients(input.classId)),
      send: os.messages.send.handler(({ input }) => {
        const allowed = new Map(recipients(input.classId).map((r) => [r.person.id, r]));
        if (!input.recipientIds.every((rid) => allowed.has(rid))) throw new ORPCError("FORBIDDEN");
        // One conversation per family, staff in every one, so families never see each other.
        const staff: string[] = [];
        const families = new Map<string, string[]>();
        for (const rid of new Set(input.recipientIds)) {
          const r = allowed.get(rid);
          const family = r?.role === "guardian" ? r.child?.id : r?.role === "student" ? rid : null;
          if (family) families.set(family, [...(families.get(family) ?? []), rid]);
          else staff.push(rid);
        }
        const groups = families.size ? [...families.values()] : [[]];
        return groups.map((family) => {
          const c: StoredConversation = {
            id: `cnv_${crypto.randomUUID()}`,
            schoolId: data.school.schoolId,
            classId: input.classId,
            subject: input.subject,
            participantIds: [me, ...family, ...staff],
            unreadFor: [...family, ...staff],
            starredBy: [],
            archivedBy: [],
          };
          data.conversations.push(c);
          post(c, input.body);
          return view(c);
        });
      }),
      reply: os.messages.reply.handler(({ input }) => post(find(input.conversationId), input.body)),
      update: os.messages.update.handler(({ input }) => {
        const c = find(input.conversationId);
        const set = (list: string[], on: boolean | undefined) =>
          on === undefined ? list : on ? [...new Set([...list, me])] : list.filter((p) => p !== me);
        c.unreadFor = set(c.unreadFor, input.unread);
        c.starredBy = set(c.starredBy, input.starred);
        c.archivedBy = set(c.archivedBy, input.archived);
        return view(c);
      }),
    },
  });

  function mine() {
    return data.conversations.filter((c) => c.participantIds.includes(me));
  }

  function find(conversationId: string) {
    const c = mine().find((x) => x.id === conversationId);
    if (!c) throw new ORPCError("NOT_FOUND");
    return c;
  }

  function view(c: StoredConversation): Conversation {
    const thread = data.messages.filter((m) => m.conversationId === c.id);
    const lastMessage = thread.at(-1);
    if (!lastMessage) throw new Error(`Conversation ${c.id} has no messages`);
    return {
      id: c.id,
      schoolId: c.schoolId,
      classId: c.classId,
      subject: c.subject,
      participants: c.participantIds.flatMap((p) => byId.get(p) ?? []),
      lastMessage,
      messageCount: thread.length,
      unread: c.unreadFor.includes(me),
      starred: c.starredBy.includes(me),
      archived: c.archivedBy.includes(me),
    };
  }

  /** A new message is unread for everyone else and brings the conversation back to their inbox. */
  function post(c: StoredConversation, body: string): Message {
    const m: Message = {
      id: `msg_${crypto.randomUUID()}`,
      schoolId: c.schoolId,
      conversationId: c.id,
      authorId: me,
      body,
      sentAt: new Date().toISOString(),
    };
    data.messages.push(m);
    c.unreadFor = c.participantIds.filter((p) => p !== me);
    c.archivedBy = [];
    return m;
  }

  /**
   * Who the teacher may write to about a class: its students, their guardians and its other teachers.
   * Never another class's people. Students and guardians writing back reach staff only (#27).
   */
  function recipients(classId: string): Recipient[] {
    if (!teaches(classId)) throw new ORPCError("NOT_FOUND");
    const inClass = data.enrolments.filter((e) => e.classId === classId && e.personId !== me);
    return inClass
      .flatMap((e): Recipient[] => {
        const person = byId.get(e.personId);
        if (!person) return [];
        if (e.role === "teacher") return [{ person, role: "teacher" }];
        const guardians = data.guardianships
          .filter((g) => g.studentId === person.id)
          .flatMap((g): Recipient[] => {
            const guardian = byId.get(g.guardianId);
            return guardian ? [{ person: guardian, role: "guardian", child: person }] : [];
          });
        return [{ person, role: "student" }, ...guardians];
      })
      .sort((a, b) => a.person.familyName.localeCompare(b.person.familyName));
  }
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

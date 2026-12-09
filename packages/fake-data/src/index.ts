// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { Faker, en } from "@faker-js/faker";
import { implement, ORPCError, createRouterClient } from "@orpc/server";
import { contract } from "@school-os/contract";
import type {
  ApiClient,
  CalendarEvent,
  Class,
  ClassColor,
  Enrolment,
  Person,
  School,
  TodoItem,
  UpcomingEvent,
} from "@school-os/contract";

export type FakeSchool = {
  school: School;
  teacher: Person;
  people: Person[];
  classes: Class[];
  enrolments: Enrolment[];
  todo: TodoItem[];
  upcoming: UpcomingEvent[];
  /** Calendar events; personal events are added here at run time. */
  events: CalendarEvent[];
  feedToken: string;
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

function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/** Same seed and day, same school: tests and screenshots stay stable. Dates are relative to `today`. */
export function generateSchool(seed = 1, today = startOfToday()): FakeSchool {
  const faker = new Faker({ locale: [en], seed });
  const schoolId = "sch_demo";
  const school: School = { schoolId, name: `${faker.location.city()} Academy` };

  const person = (kind: Person["kind"]): Person => ({
    id: `per_${faker.string.alphanumeric(8)}`,
    schoolId,
    givenName: faker.person.firstName(),
    familyName: faker.person.lastName(),
    kind,
  });

  const teacher = person("staff");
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

  const todo: TodoItem[] = classes
    .flatMap((c, i) =>
      Array.from({ length: (i % 2) + 1 }, (_, j) => ({
        id: `todo_${c.id}_${j}`,
        schoolId,
        classId: c.id,
        title: `${faker.helpers.arrayElement(TASKS)} ${faker.number.int({ min: 1, max: 9 })}`,
        detail: `${faker.number.int({ min: 3, max: 20 })} to grade`,
        dueAt: at(faker.number.int({ min: -2, max: 3 }), 15),
      })),
    )
    .sort((a, b) => a.dueAt.localeCompare(b.dueAt));

  const upcoming: UpcomingEvent[] = classes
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

  return {
    school,
    teacher,
    people: [teacher, ...students],
    classes,
    enrolments,
    todo,
    upcoming,
    events,
    feedToken: faker.string.alphanumeric(32),
  };
}

/** The contract answered from memory, signed in as the fake teacher. */
export function createFakeRouter(data: FakeSchool = generateSchool()) {
  const os = implement(contract);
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
    school: { current: os.school.current.handler(() => data.school) },
    people: { me: os.people.me.handler(() => data.teacher) },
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
    agenda: {
      mine: os.agenda.mine.handler(() => ({
        todo: data.todo.filter((t) => teaches(t.classId)),
        upcoming: data.upcoming.filter((e) => teaches(e.classId)),
      })),
    },
    calendar: {
      // shortcut: one signed-in person, so every personal event is theirs; filter by owner once there are real accounts.
      events: os.calendar.events.handler(({ input }) =>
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
  });
}

export function createFakeClient(data?: FakeSchool): ApiClient {
  return createRouterClient(createFakeRouter(data));
}

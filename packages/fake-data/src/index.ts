// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { Faker, en } from "@faker-js/faker";
import { implement, ORPCError, createRouterClient } from "@orpc/server";
import { contract } from "@school-os/contract";
import type {
  ApiClient,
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
};

const SUBJECTS = ["Maths", "English", "Science", "History", "Arabic", "Quran", "Art"];
const COLORS: ClassColor[] = ["blue", "teal", "green", "amber", "rose", "violet"];
const TASKS = ["Homework", "Quiz", "Essay", "Worksheet", "Project draft", "Lab report"];
const EVENTS = ["Unit test", "Field trip", "Guest speaker", "Presentations", "Review day"];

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
      startsAt: at(i + 1, 8 + i),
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

  return { school, teacher, people: [teacher, ...students], classes, enrolments, todo, upcoming };
}

/** The contract answered from memory, signed in as the fake teacher. */
export function createFakeRouter(data: FakeSchool = generateSchool()) {
  const os = implement(contract);
  const byId = new Map(data.people.map((p) => [p.id, p]));
  const teaches = (classId: string) =>
    data.enrolments.some(
      (e) => e.classId === classId && e.personId === data.teacher.id && e.role === "teacher",
    );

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
  });
}

export function createFakeClient(data?: FakeSchool): ApiClient {
  return createRouterClient(createFakeRouter(data));
}

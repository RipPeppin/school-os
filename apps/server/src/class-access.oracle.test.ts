/**
 * Needs PostgreSQL. This oracle owns who the server lets into a class and a student's records as roles,
 * teaching, covers and family links change one after another, as `docs/privacy.md` promises it. It asks
 * the running server, so it covers how the facts are gathered from the database, which
 * `packages/contract/src/access.oracle.test.ts` takes as given.
 *
 * One teacher who is also a parent lives through up to six changes. After each one the server answers
 * six questions, and the model, which reads only the changes, says what each answer must be:
 *
 * ```ts
 * [teach math, take the teacher role] // → no class list, no gradebook, no student
 * [cover math today, next day] // → the class list yesterday, nothing today
 * [teach math, link the student without grades] // → the class stays, the student's grades close
 * ```
 *
 * Limits: the parent role stays, since the import gives it to every guardian. What a teacher keeps of a
 * student who left their class isn't asked: no document decides it.
 */
import { ORPCError } from "@orpc/server";
import type { Role } from "@school-os/contract";
import { DEMO, generateDataset } from "@school-os/fake-data";
import { differs, type Observation, oracleProperty, pass } from "@tanstack/oracles";
import { and, eq } from "drizzle-orm";
import { array, constant, constantFrom, integer, oneof, record } from "fast-check";
import { afterAll, beforeAll, vi } from "vitest";
import { describePostgres } from "./testing.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";

// The same two people ask thousands of questions a minute, more than the server lets anyone.
vi.mock(import("./request-guards.ts"), async (original) => ({
  ...(await original()),
  rateLimit: () => () => true,
}));

const FIRST_DAY = "2026-12-09";
const CLASSES = ["math", "art"] as const;
type ClassName = (typeof CLASSES)[number];
type Change =
  | { kind: "takeRole" }
  | { kind: "giveRole" }
  /** The assignment's first and last day, counted from today. Null: open. */
  | { kind: "teach"; class: ClassName; from: number | null; to: number | null }
  | { kind: "stopTeaching"; class: ClassName }
  | { kind: "cover"; class: ClassName; from: number; days: number }
  | { kind: "takeCoverBack"; class: ClassName }
  | { kind: "link"; seesGrades: boolean }
  | { kind: "unlink" }
  | { kind: "nextDay" };

/** What one person gets. The student is in math, not in art. */
type Access = {
  classList: Record<ClassName, boolean>;
  gradebook: Record<ClassName, boolean>;
  attendance: boolean;
  /** Which of the student's classes show grades; "their others" are ones this person never teaches. */
  grades: { math: boolean; others: boolean };
};

const inClass = constantFrom(...CLASSES);
const change = oneof(
  record({ kind: constant("takeRole" as const) }),
  record({ kind: constant("giveRole" as const) }),
  record({
    kind: constant("teach" as const),
    class: inClass,
    from: constantFrom(null, -2, 0, 1),
    to: constantFrom(null, 1, 2),
  }),
  record({
    kind: constant("teach" as const),
    class: inClass,
    from: constantFrom(null, -2),
    to: constantFrom(-1, 0),
  }),
  record({ kind: constant("stopTeaching" as const), class: inClass }),
  record({
    kind: constant("cover" as const),
    class: inClass,
    from: integer({ min: -1, max: 1 }),
    days: integer({ min: 0, max: 1 }),
  }),
  record({ kind: constant("takeCoverBack" as const), class: inClass }),
  record({ kind: constant("link" as const), seesGrades: constantFrom(true, false) }),
  record({ kind: constant("unlink" as const) }),
  record({ kind: constant("nextDay" as const) }),
);

// ---- The model: the privacy table, in its own words.

type Span = { from: number; to: number };
type World = {
  day: number;
  teacher: boolean;
  teaches: Partial<Record<ClassName, Span>>;
  covers: Record<ClassName, Span[]>;
  link: { seesGrades: boolean } | null;
};
const start = (): World => ({
  day: 0,
  teacher: true,
  teaches: {},
  covers: { math: [], art: [] },
  link: null,
});
const after = (w: World, c: Change): World => {
  switch (c.kind) {
    case "takeRole":
      return { ...w, teacher: false };
    case "giveRole":
      return { ...w, teacher: true };
    case "teach": {
      const span = {
        from: c.from === null ? -Infinity : w.day + c.from,
        to: c.to === null ? Infinity : w.day + c.to,
      };
      return { ...w, teaches: { ...w.teaches, [c.class]: span } };
    }
    case "stopTeaching":
      return { ...w, teaches: { ...w.teaches, [c.class]: undefined } };
    case "cover": {
      // Cover goes only to a teacher; the server refuses the rest.
      if (!w.teacher) return w;
      const span = { from: w.day + c.from, to: w.day + c.from + c.days };
      return { ...w, covers: { ...w.covers, [c.class]: [...w.covers[c.class], span] } };
    }
    case "takeCoverBack":
      // A cover that is over stays on record.
      return {
        ...w,
        covers: { ...w.covers, [c.class]: w.covers[c.class].filter((s) => s.to < w.day) },
      };
    case "link":
      return { ...w, link: { seesGrades: c.seesGrades } };
    case "unlink":
      return { ...w, link: null };
    case "nextDay":
      return { ...w, day: w.day + 1 };
    default:
      return c satisfies never;
  }
};
const owed = (w: World): Access => {
  const now = (s: Span | undefined) => !!s && s.from <= w.day && w.day <= s.to;
  const teaches = (k: ClassName) => w.teacher && now(w.teaches[k]);
  const covers = (k: ClassName) => w.teacher && w.covers[k].some(now);
  return {
    classList: { math: teaches("math") || covers("math"), art: teaches("art") || covers("art") },
    gradebook: { math: teaches("math"), art: teaches("art") },
    attendance: w.link !== null || teaches("math"),
    grades: w.link
      ? { math: w.link.seesGrades, others: w.link.seesGrades }
      : { math: teaches("math"), others: false },
  };
};
const worlds = (changes: readonly Change[]) => {
  let w = start();
  return changes.map((c) => (w = after(w, c)));
};
const model = (changes: readonly Change[]) => worlds(changes).map(owed);

const STATES = [
  "former teacher with a class",
  "former teacher with a cover",
  "role given back",
  "assignment over",
  "cover over",
  "cover taken back",
  "class not started",
  "teacher of their own child",
  "no grades by guardianship",
] as const;
const reached = (changes: readonly Change[]) => {
  const found = new Set<(typeof STATES)[number]>();
  let taken = false;
  const all = worlds(changes);
  for (const [i, w] of all.entries()) {
    const now = (s: Span | undefined) => !!s && s.from <= w.day && w.day <= s.to;
    const c = changes[i];
    // In force until this change. Taking it back needs no other day, so `now` is right for both.
    if (c?.kind === "takeCoverBack" && w.teacher && all[i - 1]?.covers[c.class].some(now))
      found.add("cover taken back");
    if (w.teacher && CLASSES.some((k) => (w.teaches[k]?.from ?? w.day) > w.day))
      found.add("class not started");
    const over = (s: Span | undefined) => !!s && s.to < w.day;
    const taught = CLASSES.filter((k) => now(w.teaches[k]));
    const covers = CLASSES.flatMap((k) => w.covers[k]);
    if (!w.teacher && taught.length > 0) found.add("former teacher with a class");
    if (!w.teacher && covers.some(now)) found.add("former teacher with a cover");
    if (w.teacher && taken && taught.length > 0) found.add("role given back");
    if (CLASSES.some((k) => over(w.teaches[k]))) found.add("assignment over");
    if (covers.some(over)) found.add("cover over");
    if (w.teacher && w.link && taught.includes("math")) found.add("teacher of their own child");
    if (w.link?.seesGrades === false) found.add("no grades by guardianship");
    taken ||= !w.teacher;
  }
  return [...found];
};

describePostgres("who the server lets into a class", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  let clock: typeof import("./clock.ts");
  const dbs = suiteDatabases("class_access");
  const as = serverAs(() => app);

  // The person has no staff role, and their own classes and children are cleared before each history.
  const me = DEMO.homeroomTeacher;
  const data = generateDataset();
  const [math, student] = (() => {
    const section = data.sections.find(
      (s) => s.teacherIds.includes(me) && s.studentIds.length > 0,
    )!;
    return [section, section.studentIds[0]!] as const;
  })();
  const art = data.sections.find((s) => s.id !== math.id && !s.studentIds.includes(student))!;
  const idOf = { math: math.id, art: art.id };

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    clock = await import("./clock.ts");
    clock.setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    app = (await import("./app.ts")).app;
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("a") });
  }, 120_000);
  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const setDay = (day: number) =>
    clock.setNow(`${clock.addDays(FIRST_DAY, day)}${FAKE_SCHOOL_NOW.slice(FIRST_DAY.length)}`);

  const person = () => index.schoolSchema.person;
  const setRoles = (roles: Role[]) =>
    index.schoolDb(dbs.url("a")).update(person()).set({ roles }).where(eq(person().id, me));
  const isTeacher = async () => {
    const rows = index.schoolDb(dbs.url("a")).select().from(person());
    return (await rows.where(eq(person().id, me)))[0]!.roles.includes("teacher");
  };

  async function reset() {
    const db = index.schoolDb(dbs.url("a"));
    const t = index.schoolSchema;
    setDay(0);
    await db.delete(t.sectionMember).where(eq(t.sectionMember.personId, me));
    await db.delete(t.coverGrant).where(eq(t.coverGrant.teacherId, me));
    await db.delete(t.guardianship).where(eq(t.guardianship.guardianId, me));
    await setRoles(["teacher", "parent"]);
  }

  /** Through the server where the app has a way; teaching and family links come only from an import. */
  async function apply(c: Change, day: number) {
    const db = index.schoolDb(dbs.url("a"));
    const t = index.schoolSchema;
    const principal = as(DEMO.principal);
    const on = (offset: number | null) =>
      offset === null ? null : clock.addDays(FIRST_DAY, day + offset);
    switch (c.kind) {
      case "takeRole":
        // Taking it twice answers NOT_FOUND: they are no teacher any more.
        if (await isTeacher()) await principal.core.setTeacher({ personId: me, teacher: false });
        return;
      case "giveRole":
        // Straight into the database: the server can't give it to a parent yet (issue 1090).
        await setRoles(["teacher", "parent"]);
        return;
      case "teach": {
        const dates = { startsOn: on(c.from), endsOn: on(c.to) };
        await db
          .insert(t.sectionMember)
          .values({ sectionId: idOf[c.class], personId: me, kind: "teacher", ...dates })
          .onConflictDoUpdate({
            target: [t.sectionMember.sectionId, t.sectionMember.personId],
            set: dates,
          });
        return;
      }
      case "stopTeaching":
        await db
          .delete(t.sectionMember)
          .where(
            and(eq(t.sectionMember.sectionId, idOf[c.class]), eq(t.sectionMember.personId, me)),
          );
        return;
      case "cover":
        await principal.core
          .grantCover({
            sectionId: idOf[c.class],
            teacherId: me,
            startsOn: clock.addDays(FIRST_DAY, day + c.from),
            endsOn: clock.addDays(FIRST_DAY, day + c.from + c.days),
          })
          .catch((e: unknown) => {
            if (!(e instanceof ORPCError && e.code === "BAD_REQUEST")) throw e;
          });
        return;
      case "takeCoverBack": {
        const mine = (await principal.core.covers()).filter(
          (g) => g.teacher.id === me && g.sectionId === idOf[c.class],
        );
        await Promise.all(mine.map(({ id }) => principal.core.takeCoverBack({ id })));
        return;
      }
      case "link":
        await db
          .insert(t.guardianship)
          .values({
            id: "oracle-link",
            schoolId: data.school.id,
            guardianId: me,
            studentId: student,
            seesGrades: c.seesGrades,
            receivesNotices: true,
            canPickUp: true,
            separateHousehold: false,
          })
          .onConflictDoUpdate({
            target: [t.guardianship.guardianId, t.guardianship.studentId],
            set: { seesGrades: c.seesGrades },
          });
        return;
      case "unlink":
        await db.delete(t.guardianship).where(eq(t.guardianship.guardianId, me));
        return;
      case "nextDay":
        setDay(day + 1);
    }
  }

  /** Refused is an answer. Anything else that goes wrong is not. */
  const allowed = <T>(call: Promise<T>) =>
    call.catch((e: unknown) => {
      if (e instanceof ORPCError && e.code === "FORBIDDEN") return null;
      throw e;
    });
  async function ask(): Promise<Access> {
    const mine = as(me);
    const [listMath, listArt, bookMath, bookArt, attendance, grades] = await Promise.all([
      allowed(mine.core.roster({ sectionId: math.id })),
      allowed(mine.core.roster({ sectionId: art.id })),
      allowed(mine.gradebook.section({ sectionId: math.id })),
      allowed(mine.gradebook.section({ sectionId: art.id })),
      allowed(mine.attendance.forStudent({ studentId: student })),
      allowed(mine.gradebook.studentGrades({ studentId: student })),
    ]);
    const shown = (grades ?? []).map((g) => g.section.id);
    return {
      classList: { math: !!listMath, art: !!listArt },
      gradebook: { math: !!bookMath, art: !!bookArt },
      attendance: !!attendance,
      grades: { math: shown.includes(math.id), others: shown.some((id) => id !== math.id) },
    };
  }

  const answers = (seen: readonly Observation[]) =>
    seen.find((o) => o.checkpoint === "answers")?.value;
  oracleProperty<Change[], Access[]>({
    id: "class-access",
    law: {
      statement:
        "After every change, a person opens a class list exactly while they hold the teacher role and teach or cover the class that day, its gradebook only while they teach it, and a student's attendance and grades only as the student's guardian, or as a teacher of the student's class, for that class; a guardian without seesGrades gets no grades.",
      authority:
        "docs/privacy.md: 'Class means students in sections the teacher teaches this term'; 'a substitute gets the class list and the register on the covered days only, never the gradebook'; 'a teacher who is also a parent sees their own child only as a parent, never with staff powers'; 'the substitute's next request is refused'. Issue 120: 'A guardian without seesGrades cannot read that child's grades or work'. docs/privacy.md: 'Someone without the teacher role gets nothing of a class through having taught or covered it, whatever other role they hold; giving the role back brings the classes back'.",
      limits:
        "One person, one student and two classes. Staff roles and students who leave are other tests' work.",
    },
    owns: ["src/access.ts"],
    timeout: 60_000,
    histories: {
      arbitrary: array(change, { minLength: 1, maxLength: 6 }),
      states: STATES,
      constructed: [
        {
          name: "the role goes and comes back while they teach and cover",
          enters: ["former teacher with a class", "former teacher with a cover", "role given back"],
          build: (): Change[] => [
            { kind: "teach", class: "math", from: null, to: null },
            { kind: "cover", class: "art", from: 0, days: 1 },
            { kind: "takeRole" },
            { kind: "giveRole" },
          ],
        },
        {
          name: "a class and a cover end overnight",
          enters: ["assignment over", "cover over"],
          build: (): Change[] => [
            { kind: "teach", class: "math", from: null, to: 0 },
            { kind: "cover", class: "art", from: 0, days: 0 },
            { kind: "nextDay" },
          ],
        },
        {
          name: "a cover is taken back the same day",
          enters: ["cover taken back"],
          build: (): Change[] => [
            { kind: "cover", class: "art", from: 0, days: 1 },
            { kind: "takeCoverBack", class: "art" },
          ],
        },
        {
          name: "a class starts tomorrow",
          enters: ["class not started"],
          build: (): Change[] => [
            { kind: "teach", class: "math", from: 1, to: null },
            { kind: "nextDay" },
          ],
        },
        {
          name: "a teacher's own child, without grades",
          enters: ["teacher of their own child", "no grades by guardianship"],
          build: (): Change[] => [
            { kind: "teach", class: "math", from: null, to: null },
            { kind: "link", seesGrades: false },
            { kind: "link", seesGrades: true },
          ],
        },
      ],
      runs: 25,
      fixedSeeds: [20261229],
    },
    reached,
    model,
    driver: async (changes, observe) => {
      await reset();
      const seen: Access[] = [];
      let day = 0;
      for (const c of changes) {
        await apply(c, day);
        if (c.kind === "nextDay") day += 1;
        seen.push(await ask());
      }
      observe("answers", seen);
    },
    check: (_, seen, expected) => differs("answers", "access", answers(seen), expected) ?? pass,
    calibrations: [
      {
        name: "the class stays open without the role",
        law: "access",
        history: { constructed: "the role goes and comes back while they teach and cover" },
        // As if taking the role, the third change, had done nothing.
        corrupt: (seen, changes) => {
          const taught = model(changes.filter((c) => c.kind !== "takeRole"));
          return seen.map((o) => ({ ...o, value: [...taught.slice(0, 2), taught[1], taught[2]] }));
        },
      },
    ],
  });
});

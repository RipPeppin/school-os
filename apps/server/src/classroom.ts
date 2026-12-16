// The Google Classroom adapter (issues 22 and 132): one per outside system (AGENTS.md). With
// GOOGLE_CLASSROOM_IMPORT=on it reads Google's Classroom API as the signed-in teacher, read-only. In
// development and tests it reads the made-up Classroom from the contract (classroom-demo.ts) instead. Otherwise
// Classroom is unavailable. Every read is whole or throws: a partial read never imports.
import {
  CLASSROOM_SCOPES,
  type ClassroomClass,
  ClassroomError,
  type ClassroomProblem,
  type ClassroomSource,
  demoClassroom,
} from "@school-os/contract";
import * as z from "zod";
import type { SignedIn } from "./access.ts";
import { config } from "./config.ts";
import { sectionsWhere, toPerson } from "./core.ts";
import { schoolSchema as t } from "./db/index.ts";

const API = "https://classroom.googleapis.com/v1";

const failing = (problem: ClassroomProblem): ClassroomSource => ({
  courses: () => Promise.reject(new ClassroomError(problem)),
  read: () => Promise.reject(new ClassroomError(problem)),
});

// Google's answers, parsed once where they enter.
const GoogleDate = z.object({ year: z.number(), month: z.number(), day: z.number() });
const day = (d: z.infer<typeof GoogleDate>) =>
  `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
const Course = z.object({
  id: z.string(),
  name: z.string(),
  section: z.string().optional(),
  gradebookSettings: z
    .object({
      gradeCategories: z.array(z.object({ id: z.string(), name: z.string() })).optional(),
    })
    .optional(),
});
const Student = z.object({
  userId: z.string(),
  profile: z.object({
    name: z
      .object({ givenName: z.string().optional(), familyName: z.string().optional() })
      .optional(),
    emailAddress: z.string().optional(),
  }),
});
const CourseWork = z.object({
  id: z.string(),
  title: z.string(),
  maxPoints: z.number().optional(),
  dueDate: GoogleDate.optional(),
  creationTime: z.string(),
  gradeCategory: z.object({ id: z.string() }).optional(),
  gradingPeriodId: z.string().optional(),
});
const Submission = z.object({
  courseWorkId: z.string(),
  userId: z.string(),
  draftGrade: z.number().optional(),
  assignedGrade: z.number().optional(),
});
const GradingPeriods = z.object({
  gradingPeriods: z
    .array(
      z.object({
        id: z.string(),
        startDate: GoogleDate.optional(),
        endDate: GoogleDate.optional(),
      }),
    )
    .optional(),
});

const Page = z.object({ nextPageToken: z.string().optional() }).catchall(z.unknown());

/** Classroom's API as the person whose token this is. `fetchFn` is for tests. */
export function googleClassroom(token: string, fetchFn: typeof fetch = fetch): ClassroomSource {
  async function get(path: string, params: Record<string, string> = {}): Promise<unknown> {
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetchFn(url, { headers: { authorization: `Bearer ${token}` } });
    } catch {
      throw new ClassroomError({ kind: "readFailed" });
    }
    if (res.status === 401) throw new ClassroomError({ kind: "expired" });
    if (res.status === 403) {
      const text = await res.text().catch(() => "");
      throw new ClassroomError(
        /SCOPE_INSUFFICIENT|insufficient authentication scopes/i.test(text)
          ? { kind: "missingScopes", missing: [...CLASSROOM_SCOPES] }
          : { kind: "refused" },
      );
    }
    if (!res.ok) throw new ClassroomError({ kind: "readFailed" });
    return res.json().catch(() => undefined);
  }
  const parse = <T>(schema: z.ZodType<T>, value: unknown): T => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new ClassroomError({ kind: "readFailed" });
    return parsed.data;
  };
  /** Every page of a list, or nothing. */
  async function all<T>(path: string, key: string, item: z.ZodType<T>, params = {}) {
    const items: T[] = [];
    let pageToken: string | undefined;
    do {
      const page = parse(
        Page,
        // oxlint-disable-next-line no-await-in-loop -- each page needs the token from the one before
        await get(path, { ...params, pageSize: "100", ...(pageToken ? { pageToken } : {}) }),
      );
      items.push(...(parse(z.array(item).optional(), page[key]) ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return items;
  }

  const mine = () => all("courses", "courses", Course, { teacherId: "me", courseStates: "ACTIVE" });
  return {
    async courses() {
      const courses = await mine();
      return courses.map((c) => ({
        id: c.id,
        name: c.name,
        ...(c.section ? { section: c.section } : {}),
      }));
    },
    async read(courseId): Promise<ClassroomClass> {
      // Only a class this person teaches, not any course their Google account can see.
      if (!(await mine()).some((c) => c.id === courseId))
        throw new ClassroomError({ kind: "refused" });
      const id = encodeURIComponent(courseId);
      const [course, students, work, submissions, periods] = await Promise.all([
        get(`courses/${id}`).then((v) => parse(Course, v)),
        all(`courses/${id}/students`, "students", Student),
        all(`courses/${id}/courseWork`, "courseWork", CourseWork),
        all(`courses/${id}/courseWork/-/studentSubmissions`, "studentSubmissions", Submission),
        get(`courses/${id}/gradingPeriodSettings`).then((v) => parse(GradingPeriods, v)),
      ]);
      return {
        course: {
          id: course.id,
          name: course.name,
          ...(course.section ? { section: course.section } : {}),
        },
        students: students.map((s) => ({
          userId: s.userId,
          givenName: s.profile.name?.givenName ?? "",
          familyName: s.profile.name?.familyName ?? "",
          ...(s.profile.emailAddress ? { email: s.profile.emailAddress } : {}),
        })),
        categories: course.gradebookSettings?.gradeCategories ?? [],
        gradingPeriods: (periods.gradingPeriods ?? []).flatMap((p) =>
          p.startDate && p.endDate
            ? [{ id: p.id, startsOn: day(p.startDate), endsOn: day(p.endDate) }]
            : [],
        ),
        coursework: work.map((w) => ({
          id: w.id,
          title: w.title,
          ...(w.maxPoints ? { maxPoints: w.maxPoints } : {}),
          ...(w.dueDate ? { dueOn: day(w.dueDate) } : {}),
          createdOn: w.creationTime.slice(0, 10),
          ...(w.gradeCategory ? { categoryId: w.gradeCategory.id } : {}),
          ...(w.gradingPeriodId ? { gradingPeriodId: w.gradingPeriodId } : {}),
        })),
        grades: submissions.map((s) => ({
          courseworkId: s.courseWorkId,
          userId: s.userId,
          ...(s.draftGrade !== undefined ? { draft: s.draftGrade } : {}),
          ...(s.assignedGrade !== undefined ? { returned: s.assignedGrade } : {}),
        })),
      };
    },
  };
}

/** Tests put a source here to try Classroom's failure states. */
export const classroomForTests: { source?: ((c: SignedIn) => ClassroomSource) | undefined } = {};

/** The Classroom this person's import reads. */
export async function classroomFor(c: SignedIn): Promise<ClassroomSource> {
  if (classroomForTests.source) return classroomForTests.source(c);
  if (config.GOOGLE_CLASSROOM_IMPORT === "on") {
    // The token is checked on each read, so a token that expires mid-session says so.
    const access = async () => {
      const got = (await c.googleToken?.()) ?? "notConnected";
      if (got === "notConnected" || got === "expired") throw new ClassroomError({ kind: got });
      const missing = CLASSROOM_SCOPES.filter((s) => !got.scopes.includes(s));
      if (missing.length) throw new ClassroomError({ kind: "missingScopes", missing });
      return googleClassroom(got.token);
    };
    return {
      courses: async () => (await access()).courses(),
      read: async (courseId) => (await access()).read(courseId),
    };
  }
  if (!config.dev) return failing({ kind: "unavailable" });
  // Development and tests only: a made-up Classroom built from the school's own classes.
  const [sections, people, categories] = await Promise.all([
    sectionsWhere(c.db),
    c.db.select().from(t.person),
    c.db.select().from(t.category),
  ]);
  return demoClassroom({
    today: c.today,
    viewer: toPerson(c.viewer),
    sections,
    people: people.map(toPerson),
    categories,
  });
}

import { ORPCError, os } from "@orpc/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { auth } from "./auth.js";
import { db, schema } from "./db/index.js";
import { boss, GRADE_POSTED, startBoss, type GradePosted } from "./jobs.js";

const { person, classSection, enrolment, assignment, grade } = schema;

const base = os.$context<{ headers: Headers }>();

// Resolves the signed-in teacher; every query below is scoped by teacher.schoolId.
const teacherOnly = base.middleware(async ({ context, next }) => {
  const s = await auth.api.getSession({ headers: context.headers });
  if (!s) throw new ORPCError("UNAUTHORIZED");
  const [teacher] = await db.select().from(person)
    .where(and(eq(person.userId, s.user.id), eq(person.role, "teacher")));
  if (!teacher) throw new ORPCError("FORBIDDEN");
  return next({ context: { teacher } });
});

const authed = base.use(teacherOnly);

export const roster = authed
  .route({ method: "GET", path: "/classes/{classId}/roster" })
  .input(z.object({ classId: z.uuid() }))
  .output(z.object({ classId: z.uuid(), className: z.string(), students: z.array(z.object({ id: z.uuid(), name: z.string() })) }))
  .handler(async ({ input, context: { teacher } }) => {
    const [cls] = await db.select().from(classSection).where(and(
      eq(classSection.id, input.classId),
      eq(classSection.schoolId, teacher.schoolId),
      eq(classSection.teacherId, teacher.id),
    ));
    if (!cls) throw new ORPCError("NOT_FOUND"); // also for other schools' classes: don't leak existence
    const students = await db.select({ id: person.id, name: person.name })
      .from(enrolment).innerJoin(person, eq(person.id, enrolment.studentId))
      .where(and(eq(enrolment.classSectionId, cls.id), eq(enrolment.schoolId, teacher.schoolId)))
      .orderBy(person.name);
    return { classId: cls.id, className: cls.name, students };
  });

export const saveGrade = authed
  .route({ method: "PUT", path: "/grades" })
  .input(z.object({ assignmentId: z.uuid(), studentId: z.uuid(), score: z.number().min(0) }))
  .handler(async ({ input, context: { teacher } }) => {
    const [a] = await db.select({ id: assignment.id, title: assignment.title, maxPoints: assignment.maxPoints })
      .from(assignment)
      .innerJoin(classSection, eq(classSection.id, assignment.classSectionId))
      .innerJoin(enrolment, and(eq(enrolment.classSectionId, classSection.id), eq(enrolment.studentId, input.studentId)))
      .where(and(eq(assignment.id, input.assignmentId), eq(assignment.schoolId, teacher.schoolId), eq(classSection.teacherId, teacher.id)));
    if (!a) throw new ORPCError("NOT_FOUND");
    if (input.score > a.maxPoints) {
      throw new ORPCError("BAD_REQUEST", { message: `score must be between 0 and ${a.maxPoints}` });
    }
    const [saved] = await db.insert(grade)
      .values({ schoolId: teacher.schoolId, assignmentId: a.id, studentId: input.studentId, score: input.score })
      .onConflictDoUpdate({ target: [grade.assignmentId, grade.studentId], set: { score: input.score, updatedAt: new Date() } })
      .returning();
    await startBoss();
    // shortcut: enqueue is not in the grade's transaction; use send({ db }) in a tx if a lost job matters
    await boss.send(GRADE_POSTED, {
      schoolId: teacher.schoolId, studentId: input.studentId, assignmentTitle: a.title, score: input.score, maxPoints: a.maxPoints,
    } satisfies GradePosted);
    return { id: saved!.id, score: saved!.score };
  });

export const router = { roster, saveGrade };
export type Router = typeof router;

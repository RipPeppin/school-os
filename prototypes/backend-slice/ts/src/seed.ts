// Fake data only. Wipes and re-creates two schools.
import { sql } from "drizzle-orm";
import { auth } from "./auth.js";
import { db, schema } from "./db/index.js";

export const SEED_PASSWORD = "dev-password-123";

export async function seed() {
  await db.execute(sql`truncate notification, grade, assignment, enrolment, class_section, person, school, session, account, verification, "user" cascade`);
  for (const key of ["a", "b"]) {
    const [s] = await db.insert(schema.school).values({ name: `Fake School ${key.toUpperCase()}` }).returning();
    const { user } = await auth.api.signUpEmail({ body: { email: `teacher-${key}@example.test`, password: SEED_PASSWORD, name: `Teacher ${key.toUpperCase()}` } });
    const [t] = await db.insert(schema.person).values({ schoolId: s!.id, role: "teacher", name: `Teacher ${key.toUpperCase()}`, userId: user.id }).returning();
    const [c] = await db.insert(schema.classSection).values({ schoolId: s!.id, name: `Maths ${key.toUpperCase()}`, teacherId: t!.id }).returning();
    const students = await db.insert(schema.person)
      .values([1, 2, 3, 4, 5].map((n) => ({ schoolId: s!.id, role: "student" as const, name: `Student ${key.toUpperCase()}${n}` }))).returning();
    await db.insert(schema.enrolment).values(students.map((st) => ({ schoolId: s!.id, classSectionId: c!.id, studentId: st.id })));
    await db.insert(schema.assignment).values([
      { schoolId: s!.id, classSectionId: c!.id, title: "Quiz 1", maxPoints: 10 },
      { schoolId: s!.id, classSectionId: c!.id, title: "Essay", maxPoints: 100 },
    ]);
  }
}

if (/seed\.[jt]s$/.test(process.argv[1] ?? "")) {
  await seed();
  console.log("seeded");
  process.exit(0);
}

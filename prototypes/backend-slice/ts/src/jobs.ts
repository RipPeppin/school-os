import { PgBoss } from "pg-boss";
import { DATABASE_URL, db, schema } from "./db/index.js";

export const GRADE_POSTED = "grade-posted";
export type GradePosted = { schoolId: string; studentId: string; assignmentTitle: string; score: number; maxPoints: number };

export const boss = new PgBoss(DATABASE_URL);
boss.on("error", console.error);

let started: Promise<unknown> | undefined;
export function startBoss() {
  return (started ??= boss.start().then(() => boss.createQueue(GRADE_POSTED)));
}

export async function startWorker() {
  await startBoss();
  await boss.work<GradePosted>(GRADE_POSTED, { pollingIntervalSeconds: 0.5 }, async (jobs) => {
    for (const { data } of jobs) {
      await db.insert(schema.notification).values({
        schoolId: data.schoolId,
        personId: data.studentId,
        kind: "grade_posted",
        body: `Grade posted for ${data.assignmentTitle}: ${data.score}/${data.maxPoints}`,
      });
    }
  });
}

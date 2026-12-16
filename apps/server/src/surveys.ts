// Anonymous surveys (issue 484). Answers are stored with no person, time or order; the invite
// records only whether someone answered, for the response rate and one answer each. Results show
// only once a survey closes, so a count that moves after one person answers can't reveal them, and
// any question fewer than SURVEY_MIN_GROUP people answered stays hidden (docs/privacy.md, Surveys).
import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import {
  AGREE_POINTS,
  type PersonId,
  type QuestionResult,
  SURVEY_MIN_GROUP,
  type SurveyAnswer,
  type SurveyAudience,
  type SurveyQuestion,
} from "@school-os/contract";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { authed, can, isStaff, isStudent } from "./access.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { noticeText } from "./notice-text.ts";

const os = authed;
type Row = typeof t.survey.$inferSelect;

const isOpen = (s: Row, today: string) => !s.closedEarly && today <= s.closesOn;

const toSurvey = (s: Row, today: string) => ({
  id: s.id,
  title: s.title,
  audience: s.audience,
  questions: s.questions,
  closesOn: s.closesOn,
  closed: !isOpen(s, today),
});

/** Everyone a survey asks, as it stands on the day it is sent. People who left can't answer, so aren't asked. */
async function audienceOf(db: SchoolDb, audience: SurveyAudience): Promise<PersonId[]> {
  const people = await db
    .select({ id: t.person.id, roles: t.person.roles, gradeLevel: t.person.gradeLevel })
    .from(t.person)
    .where(eq(t.person.disabled, false));
  if (audience.kind === "staff") return people.filter(isStaff).map((p) => p.id);
  const students = people
    .filter(
      (p) =>
        isStudent(p) &&
        (audience.grades.length === 0 ||
          (p.gradeLevel !== null && audience.grades.includes(p.gradeLevel))),
    )
    .map((p) => p.id);
  if (audience.kind === "students" || students.length === 0) return students;
  const guardians = await db
    .selectDistinct({ id: t.guardianship.guardianId })
    .from(t.guardianship)
    .innerJoin(t.person, eq(t.person.id, t.guardianship.guardianId))
    .where(
      and(
        inArray(t.guardianship.studentId, students),
        eq(t.guardianship.receivesNotices, true),
        eq(t.person.disabled, false),
      ),
    );
  return guardians.map((g) => g.id);
}

/** The answers in the survey's shape, or undefined: one per question, of the question's kind. */
export function checkAnswers(questions: SurveyQuestion[], answers: SurveyAnswer[]) {
  if (answers.length !== questions.length) return undefined;
  const checked: SurveyAnswer[] = [];
  for (const [i, q] of questions.entries()) {
    const a = answers[i] ?? null;
    const written = typeof a === "string" ? a.trim() || null : a;
    if (written === null) {
      checked.push(null);
      continue;
    }
    switch (q.kind) {
      case "agree":
      case "choice": {
        const points = q.kind === "agree" ? AGREE_POINTS : q.options.length;
        if (typeof written !== "number" || written >= points) return undefined;
        break;
      }
      case "short":
      case "long":
        if (typeof written !== "string" || (q.kind === "short" && written.length > 500))
          return undefined;
        break;
    }
    checked.push(written);
  }
  return checked;
}

/** Counts per question; a question fewer than SURVEY_MIN_GROUP people answered stays hidden. */
export function tally(questions: SurveyQuestion[], rows: SurveyAnswer[][]): QuestionResult[] {
  return questions.map((q, i) => {
    const given = rows.map((r) => r[i] ?? null).filter((a) => a !== null);
    if (given.length < SURVEY_MIN_GROUP) return { kind: "hidden" };
    if (q.kind === "short" || q.kind === "long")
      return {
        kind: "texts",
        answered: given.length,
        // Sorted, so the order says nothing about who answered first.
        texts: given.filter((a) => typeof a === "string").toSorted(),
      };
    const counts = Array.from<number>({
      length: q.kind === "agree" ? AGREE_POINTS : q.options.length,
    }).fill(0);
    for (const a of given) if (typeof a === "number") counts[a] = (counts[a] ?? 0) + 1;
    return { kind: "counts", answered: given.length, counts };
  });
}

async function surveyById(db: SchoolDb, id: string) {
  const [row] = await db.select().from(t.survey).where(eq(t.survey.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

export const surveys = {
  list: os.surveys.list.handler(async ({ context }) => {
    const { db, viewer, today } = context;
    const asked = await db
      .select({ survey: t.survey })
      .from(t.surveyInvite)
      .innerJoin(t.survey, eq(t.survey.id, t.surveyInvite.surveyId))
      .where(and(eq(t.surveyInvite.personId, viewer.id), eq(t.surveyInvite.answered, false)))
      .orderBy(t.survey.closesOn);
    const toAnswer = asked
      .map((r) => r.survey)
      .filter((s) => isOpen(s, today))
      .map((s) => toSurvey(s, today));
    if (!can.runsSurveys(viewer)) return { toAnswer, run: [] };
    const rows = await db
      .select({
        survey: t.survey,
        invited: count(),
        answered: sql<number>`count(*) filter (where ${t.surveyInvite.answered})`.mapWith(Number),
      })
      .from(t.survey)
      .leftJoin(t.surveyInvite, eq(t.surveyInvite.surveyId, t.survey.id))
      .groupBy(t.survey.id)
      .orderBy(desc(t.survey.createdAt));
    const run = rows.map((r) => ({
      ...toSurvey(r.survey, today),
      invited: r.invited,
      answered: r.answered,
    }));
    return { toAnswer, run };
  }),
  create: os.surveys.create.handler(async ({ context, input }) => {
    const { db, viewer, today, schoolId } = context;
    can.runSurveys(viewer);
    if (input.closesOn < today)
      throw new ORPCError("BAD_REQUEST", { message: "The last day has passed." });
    const invited = await audienceOf(db, input.audience);
    if (invited.length === 0)
      throw new ORPCError("BAD_REQUEST", { message: "Nobody is in that audience." });
    const id = `survey-${randomUUID()}`;
    await db.transaction(async (tx) => {
      await tx.insert(t.survey).values({ ...input, id, schoolId, authorId: viewer.id });
      await tx
        .insert(t.surveyInvite)
        .values(invited.map((personId) => ({ surveyId: id, personId })));
    });
    await context.notify?.({
      ...noticeText.newSurvey(input.title, input.closesOn),
      people: invited,
    });
    return { id, invited: invited.length };
  }),
  answer: os.surveys.answer.handler(async ({ context, input }) => {
    const { db, viewer, today, schoolId } = context;
    await db.transaction(async (tx) => {
      const invite = and(
        eq(t.surveyInvite.surveyId, input.id),
        eq(t.surveyInvite.personId, viewer.id),
      );
      const [asked] = await tx.select().from(t.surveyInvite).where(invite).for("update");
      // Not asked looks the same as no such survey.
      if (!asked) throw new ORPCError("NOT_FOUND");
      // Shared lock: a close waits for this answer, so results never change after they show.
      const [survey] = await tx
        .select()
        .from(t.survey)
        .where(eq(t.survey.id, input.id))
        .for("share");
      if (!survey || !isOpen(survey, today)) throw new ORPCError("NOT_FOUND");
      if (asked.answered) throw new ORPCError("CONFLICT");
      const answers = checkAnswers(survey.questions, input.answers);
      if (!answers)
        throw new ORPCError("BAD_REQUEST", { message: "Answers don't fit the survey." });
      await tx.update(t.surveyInvite).set({ answered: true }).where(invite);
      await tx.insert(t.surveyResponse).values({
        id: randomUUID(),
        schoolId,
        surveyId: survey.id,
        answers,
      });
    });
    return { ok: true };
  }),
  close: os.surveys.close.handler(async ({ context, input }) => {
    can.runSurveys(context.viewer);
    const closed = await context.db
      .update(t.survey)
      .set({ closedEarly: true })
      .where(eq(t.survey.id, input.id))
      .returning({ id: t.survey.id });
    if (closed.length === 0) throw new ORPCError("NOT_FOUND");
    return { ok: true };
  }),
  results: os.surveys.results.handler(async ({ context, input }) => {
    const { db, viewer, today } = context;
    can.runSurveys(viewer);
    const survey = await surveyById(db, input.id);
    if (isOpen(survey, today)) return { kind: "open" as const };
    const [asked] = await db
      .select({ invited: count() })
      .from(t.surveyInvite)
      .where(eq(t.surveyInvite.surveyId, survey.id));
    const invited = asked?.invited ?? 0;
    const rows = await db
      .select({ answers: t.surveyResponse.answers })
      .from(t.surveyResponse)
      .where(eq(t.surveyResponse.surveyId, survey.id));
    if (rows.length < SURVEY_MIN_GROUP)
      return { kind: "tooFew" as const, invited, answered: rows.length };
    return {
      kind: "shown" as const,
      invited,
      answered: rows.length,
      questions: tally(
        survey.questions,
        rows.map((r) => r.answers),
      ),
    };
  }),
};

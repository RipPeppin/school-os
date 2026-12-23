// Surveys, anonymous unless sent as named (issues 484, 594). Anonymous answers are stored with no
// person, time or order; the invite records only whether someone answered, for the response rate and
// one answer each. Results show only once a survey closes, so a count that moves after one person
// answers can't reveal them, and any question fewer than the survey's minimum group answered stays
// hidden (docs/privacy.md, Surveys). A named survey also stores and shows who gave each answer.
// Each school sets that minimum and the youngest grade students may be asked in (issue 516).
import { randomUUID } from "node:crypto";
import { ORPCError } from "@orpc/server";
import {
  AGREE_POINTS,
  type NamedAnswers,
  type PersonId,
  type QuestionResult,
  type SurveyAnswer,
  type SurveyAudience,
  type SurveyQuestion,
  type SurveyRules,
  SURVEY_KEPT_YEARS,
} from "@school-os/contract";
import { type SQL, and, count, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { type SignedIn, atSchool, authed, can, isStaff, isStudent, mustExist } from "./access.ts";
import * as audit from "./audit.ts";
import { school, schoolToday } from "./clock.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { noticeText } from "./notice-text.ts";

import { recordMatch, rankedText, type SearchTerms } from "./search-query.ts";
const os = authed;
type Row = typeof t.survey.$inferSelect;

const isOpen = (s: Row, today: string) => !s.closedEarly && today <= s.closesOn;

const toSurvey = (s: Row, today: string) => ({
  id: s.id,
  title: s.title,
  audience: s.audience,
  questions: s.questions,
  named: s.named,
  closesOn: s.closesOn,
  closed: !isOpen(s, today),
});

/**
 * Everyone a survey asks, as it stands on the day it is sent. People who left can't answer, so
 * aren't asked; nor are students younger than the school's youngest grade, or of no known grade.
 */
async function audienceOf(
  db: SchoolDb,
  audience: SurveyAudience,
  { youngestGrade }: SurveyRules,
  today: string,
): Promise<PersonId[]> {
  const people = await db
    .select({ id: t.person.id, roles: t.person.roles, gradeLevel: t.person.gradeLevel })
    .from(t.person)
    .where(atSchool(today));
  if (audience.kind === "staff") return people.filter(isStaff).map((p) => p.id);
  const students = people
    .filter(
      (p) =>
        isStudent(p) &&
        (audience.grades.length === 0 ||
          (p.gradeLevel !== null && audience.grades.includes(p.gradeLevel))) &&
        (audience.kind === "families" ||
          youngestGrade === null ||
          (p.gradeLevel !== null && p.gradeLevel >= youngestGrade)),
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
        atSchool(today),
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

/** Counts per question; a question fewer than `minGroup` people answered stays hidden. */
export function tally(
  questions: SurveyQuestion[],
  rows: SurveyAnswer[][],
  minGroup: number,
): QuestionResult[] {
  return questions.map((q, i) => {
    const given = rows.map((r) => r[i] ?? null).filter((a) => a !== null);
    if (given.length < minGroup) return { kind: "hidden" };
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

/**
 * Deletes surveys whose last day was SURVEY_KEPT_YEARS or more ago; their invites and answers go
 * with them (on delete cascade). The server's sweep runs it for every school.
 */
export async function purgeOldSurveys(db: SchoolDb) {
  const gone = await db
    .delete(t.survey)
    .where(
      lt(
        t.survey.closesOn,
        sql`${await schoolToday(db)}::date - make_interval(years => ${SURVEY_KEPT_YEARS})`,
      ),
    )
    .returning({ id: t.survey.id });
  return gone.length;
}

async function surveyById(db: SchoolDb, id: string) {
  const [row] = await db.select().from(t.survey).where(eq(t.survey.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

/** Who answered what in a named survey, by family name. */
async function namedAnswers(db: SchoolDb, surveyId: string): Promise<NamedAnswers[]> {
  const rows = await db
    .select({
      id: t.person.id,
      givenName: t.person.givenName,
      familyName: t.person.familyName,
      arabicName: t.person.arabicName,
      answers: t.surveyResponse.answers,
    })
    .from(t.surveyResponse)
    .innerJoin(t.person, eq(t.person.id, t.surveyResponse.personId))
    .where(eq(t.surveyResponse.surveyId, surveyId))
    .orderBy(t.person.familyName, t.person.givenName, t.person.id);
  return rows.map(({ answers, arabicName, ...p }) => ({
    person: { ...p, arabicName: arabicName ?? undefined },
    answers,
  }));
}

async function pendingInvitations({ db, viewer, today }: SignedIn, match?: SQL) {
  const asked = await db
    .select({ survey: t.survey })
    .from(t.surveyInvite)
    .innerJoin(t.survey, eq(t.survey.id, t.surveyInvite.surveyId))
    .where(and(eq(t.surveyInvite.personId, viewer.id), eq(t.surveyInvite.answered, false), match))
    .orderBy(t.survey.closesOn);
  return asked.map((r) => r.survey).filter((s) => isOpen(s, today));
}
export const surveys = {
  list: os.surveys.list.handler(async ({ context }) => {
    const { db, viewer, today } = context;
    const toAnswer = (await pendingInvitations(context)).map((s) => toSurvey(s, today));
    if (!can.runsSurveys(viewer)) return { toAnswer, run: [] };
    const { surveyRules: rules } = await school(db);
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
      minGroup: r.survey.minGroup,
    }));
    return { toAnswer, run, rules };
  }),
  create: os.surveys.create.handler(async ({ context, input }) => {
    const { db, viewer, today, schoolId } = context;
    can.runSurveys(viewer);
    if (input.closesOn < today)
      throw new ORPCError("BAD_REQUEST", { message: "The last day has passed." });
    const { surveyRules: rules } = await school(db);
    const { audience } = input;
    const youngest = rules.youngestGrade ?? 0;
    if (audience.kind === "students" && audience.grades.some((g) => g < youngest))
      throw new ORPCError("BAD_REQUEST", {
        message: "The school doesn't survey students that young.",
      });
    if (audience.kind === "students" && input.named && !rules.namedStudents)
      throw new ORPCError("BAD_REQUEST", {
        message: "The school doesn't allow named surveys of students.",
      });
    const invited = await audienceOf(db, audience, rules, today);
    if (invited.length === 0)
      throw new ORPCError("BAD_REQUEST", { message: "Nobody is in that audience." });
    const id = `survey-${randomUUID()}`;
    await db.transaction(async (tx) => {
      await tx
        .insert(t.survey)
        .values({ ...input, id, schoolId, authorId: viewer.id, minGroup: rules.minGroup });
      await tx
        .insert(t.surveyInvite)
        .values(invited.map((personId) => ({ surveyId: id, personId })));
    });
    await context.notify?.({
      ...noticeText.newSurvey(input.title, input.closesOn, input.named),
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
      // A page loaded before named surveys existed still promises anonymity: never store a name on that promise.
      if (survey.named && !input.named)
        throw new ORPCError("BAD_REQUEST", {
          message:
            "This survey shows your name with your answers, and your page is out of date. Reload the page, then answer again.",
        });
      const answers = checkAnswers(survey.questions, input.answers);
      if (!answers)
        throw new ORPCError("BAD_REQUEST", { message: "Answers don't fit the survey." });
      await tx.update(t.surveyInvite).set({ answered: true }).where(invite);
      await tx.insert(t.surveyResponse).values({
        id: randomUUID(),
        schoolId,
        surveyId: survey.id,
        personId: survey.named ? viewer.id : null,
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
    // Everyone asked by a named survey was told their name shows, so only what nobody answered is hidden.
    const minGroup = survey.named ? 1 : survey.minGroup;
    if (rows.length < minGroup) return { kind: "tooFew" as const, invited, answered: rows.length };
    return {
      kind: "shown" as const,
      invited,
      answered: rows.length,
      questions: tally(
        survey.questions,
        rows.map((r) => r.answers),
        minGroup,
      ),
      people: survey.named ? await namedAnswers(db, survey.id) : [],
    };
  }),
  setRules: os.surveys.setRules.handler(async ({ context, input }) => {
    const { db, viewer, schoolId } = context;
    can.setSurveyRules(viewer);
    await audit.change(db, async (tx) => {
      const [before] = await tx
        .select({ surveyRules: t.school.surveyRules })
        .from(t.school)
        .where(eq(t.school.id, schoolId))
        .for("update");
      await tx.update(t.school).set({ surveyRules: input }).where(eq(t.school.id, schoolId));
      return {
        result: null,
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: schoolId,
          action: "surveyRules.changed",
          before: mustExist(before).surveyRules,
          after: input,
        },
      };
    });
    return input;
  }),
};

/** Reuse open invitations. Never look in answers, tallies or the invitee list. */
export async function searchSurveys(c: SignedIn, q: SearchTerms) {
  const s = t.survey;
  const match = recordMatch(q, "survey", s.id, s.title);
  const runs = can.runsSurveys(c.viewer);
  const rows = runs
    ? await c.db.select().from(s).where(match).orderBy(desc(s.createdAt))
    : await pendingInvitations(c, match);
  return rows.map((r) =>
    rankedText(q, {
      kind: "survey",
      id: r.id,
      title: r.title,
      href: "/surveys#" + (runs ? "sent-" : "survey-") + encodeURIComponent(r.id),
    }),
  );
}

import { ORPCError } from "@orpc/server";
import {
  gradeChange,
  letterFor,
  noRules,
  periodOn,
  type Person as NewPerson,
  weightedPercent,
  dueAtFor,
  isScheduled,
} from "@school-os/contract";
import { type Helpers } from "./helpers.ts";

export function gradebookHandlers(h: Helpers) {
  const {
    db,
    os,
    personById,
    studentWork,
    sectionFor,
    assertNotOwnChild,
    bookOf,
    assignmentOf,
    lineItemFor,
    viewer,
    admin,
  } = h;
  const byName = (a: NewPerson, b: NewPerson) =>
    a.familyName.localeCompare(b.familyName) ||
    a.givenName.localeCompare(b.givenName) ||
    a.id.localeCompare(b.id);
  const fullName = (p: NewPerson) => `${p.givenName} ${p.familyName}`;
  /** Today's grading period, or the one asked for (issue 129). */
  const periodIdOf = (gradingPeriodId?: string) =>
    gradingPeriodId ?? periodOn(db.school.gradingPeriods, db.today)?.id;
  /** The teacher's final grade, which replaces the calculated one wherever students and parents look (issue 203). */
  const finalGradeOf = (sectionId: string, studentId: string, gradingPeriodId?: string) =>
    db.finalGrades.find(
      (g) =>
        g.sectionId === sectionId &&
        g.studentId === studentId &&
        g.gradingPeriodId === periodIdOf(gradingPeriodId),
    );
  return {
    studentGrades: os.gradebook.studentGrades.handler(({ context, input }) => {
      const view = studentWork(context, input.studentId);
      return view.sections.map((section) => {
        const book = bookOf(section, periodIdOf(input.gradingPeriodId));
        const { categories, lineItems, rules } = book;
        const dueDates = book.dueDates.filter((d) => d.studentId === input.studentId);
        // Work scheduled for a later day stays out of students' and parents' grades (issue 198).
        const results = book.results.filter(
          (r) =>
            r.studentId === input.studentId &&
            (view.seesHeld || !isScheduled(lineItemFor(r.lineItemId), db.today)),
        );
        // Students and parents see held work only once the teacher posts it; missing work still shows.
        const posted = view.seesHeld
          ? results
          : results.filter((r) => assignmentOf(lineItemFor(r.lineItemId)).posted);
        const percent =
          finalGradeOf(section.id, input.studentId, input.gradingPeriodId)?.percent ??
          weightedPercent(categories, lineItems, posted, rules, dueDates);
        const recent = posted
          .filter((r) => r.gradedAt)
          .sort(
            (a, b) =>
              b.gradedAt!.localeCompare(a.gradedAt!) || a.lineItemId.localeCompare(b.lineItemId),
          )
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
          rules,
          dueDates,
          recent,
        };
      });
    }),
    section: os.gradebook.section.handler(({ context, input }) => {
      const section = sectionFor(context, input.sectionId);
      const { categories, lineItems, results, rules, dueDates } = bookOf(
        section,
        periodIdOf(input.gradingPeriodId),
      );
      const students = section.studentIds.map(personById).sort(byName);
      const averages = Object.fromEntries(
        students.map((s) => [
          s.id,
          weightedPercent(
            categories,
            lineItems,
            results.filter((r) => r.studentId === s.id),
            rules,
            dueDates,
          ),
        ]),
      );
      const overrides = Object.fromEntries(
        students.flatMap((s) => {
          const final = finalGradeOf(section.id, s.id, input.gradingPeriodId);
          return final ? [[s.id, final.percent]] : [];
        }),
      );
      return {
        section,
        categories,
        rules,
        lineItems,
        students,
        results,
        dueDates,
        averages,
        overrides,
      };
    }),
    setGradingRules: os.gradebook.setGradingRules.handler(({ context, input }) => {
      const section = sectionFor(context, input.sectionId, "grade");
      const categories = db.categories.filter((c) => c.sectionId === section.id);
      const settingsOf = () => ({
        ...(db.gradingRules[section.id] ?? noRules),
        dropLowest: Object.fromEntries(categories.map((c) => [c.id, c.dropLowest])),
      });
      const before = settingsOf();
      const { latePercentPerDay, missingPercent, dropLowest } = input;
      db.gradingRules[section.id] = { latePercentPerDay, missingPercent };
      for (const c of categories) c.dropLowest = dropLowest[c.id] ?? c.dropLowest;
      const after = settingsOf();
      if (JSON.stringify(before) === JSON.stringify(after)) return after;
      db.auditLog.push({
        id: `audit-${db.auditLog.length + 1}`,
        schoolId: db.school.id,
        at: admin.stamp(),
        actorId: viewer(context).id,
        action: "gradingRules.changed",
        subjectId: section.id,
        before,
        after,
      });
      return after;
    }),
    setFinalGrade: os.gradebook.setFinalGrade.handler(({ context, input }) => {
      const section = sectionFor(context, input.sectionId, "grade");
      if (!section.studentIds.includes(input.studentId)) throw new ORPCError("NOT_FOUND");
      assertNotOwnChild(context, input.studentId);
      const gradingPeriodId = periodIdOf(input.gradingPeriodId);
      if (!gradingPeriodId) throw new ORPCError("NOT_FOUND");
      const existing = finalGradeOf(section.id, input.studentId, gradingPeriodId);
      const before = existing?.percent ?? null;
      if (before === input.percent) return { percent: before };
      db.finalGrades = db.finalGrades.filter((g) => g !== existing);
      if (input.percent !== null)
        db.finalGrades.push({
          sectionId: section.id,
          studentId: input.studentId,
          gradingPeriodId,
          percent: input.percent,
        });
      db.auditLog.push({
        id: `audit-${db.auditLog.length + 1}`,
        schoolId: db.school.id,
        at: admin.stamp(),
        actorId: viewer(context).id,
        action: "grade.overridden",
        subjectId: input.studentId,
        sectionId: section.id,
        gradingPeriodId,
        before,
        after: input.percent,
      });
      return { percent: input.percent };
    }),
    setResult: os.gradebook.setResult.handler(({ context, input }) => {
      const item = db.lineItems.find((li) => li.id === input.lineItemId);
      if (!item) throw new ORPCError("NOT_FOUND");
      const section = sectionFor(context, item.sectionId, "grade");
      if (!section.studentIds.includes(input.studentId)) throw new ORPCError("NOT_FOUND");
      assertNotOwnChild(context, input.studentId);
      const now = `${db.today}T${new Date().toTimeString().slice(0, 8)}`;
      let result = db.results.find(
        (r) => r.lineItemId === item.id && r.studentId === input.studentId,
      );
      if (result?.readOnly)
        throw new ORPCError("FORBIDDEN", { message: "This grade's grading period is closed." });
      if (!result) {
        result = {
          id: `${item.id}-${input.studentId}`,
          schoolId: db.school.id,
          lineItemId: item.id,
          studentId: input.studentId,
          status: "notSubmitted",
          score: null,
          submittedAt: null,
          gradedAt: null,
        };
        db.results.push(result);
      }
      const { comment, ...change } = gradeChange(result, input, now);
      Object.assign(result, change);
      if (comment) result.comment = comment;
      else delete result.comment;
      return result;
    }),
    trend: os.gradebook.trend.handler(({ context, input }) => {
      const view = studentWork(context, input.studentId);
      return view.sections.map((section) => {
        const { categories, lineItems, results, rules, dueDates } = bookOf(section, periodIdOf());
        const own = results.filter(
          (r) =>
            r.studentId === input.studentId &&
            (view.seesHeld ||
              (assignmentOf(lineItemFor(r.lineItemId)).posted &&
                !isScheduled(lineItemFor(r.lineItemId), db.today))),
        );
        // Missing work counts from its due date; graded work from when it was graded.
        const dateOf = (r: (typeof own)[number]) =>
          r.status === "missing"
            ? dueAtFor(lineItemFor(r.lineItemId), r.studentId, dueDates).slice(0, 10)
            : r.gradedAt?.slice(0, 10);
        const dates = [...new Set(own.map(dateOf).filter((d): d is string => Boolean(d)))].sort();
        const points = dates.flatMap((date) => {
          const p = weightedPercent(
            categories,
            lineItems,
            own.filter((r) => (dateOf(r) ?? "9999") <= date),
            rules,
            dueDates,
          );
          return p === null ? [] : [{ date, percent: p }];
        });
        // An override is the whole line, ending today, so the line never jumps to it (issue 203).
        const final = finalGradeOf(section.id, input.studentId);
        if (!final) return { sectionId: section.id, points };
        const days = [...new Set([...points.map((p) => p.date), db.today])].sort();
        return {
          sectionId: section.id,
          points: days.map((date) => ({ date, percent: final.percent })),
        };
      });
    }),
    glance: os.gradebook.glance.handler(({ context, input }) => {
      const section = sectionFor(context, input.sectionId);
      const { categories, lineItems, results, rules, dueDates } = bookOf(section, periodIdOf());
      const perStudent = section.studentIds
        .map(personById)
        .sort(byName)
        .map((student) => {
          const own = results.filter((r) => r.studentId === student.id);
          return {
            student,
            // The teacher's final grade replaces the calculated one here too (issue 309).
            percent:
              finalGradeOf(section.id, student.id)?.percent ??
              weightedPercent(categories, lineItems, own, rules, dueDates),
            missing: own.filter((r) => r.status === "missing").length,
          };
        });
      const distribution = db.school.scoreScale.map(({ label }) => ({
        letter: label,
        count: perStudent.filter((s) => letterFor(s.percent, db.school.scoreScale) === label)
          .length,
      }));
      const struggling = perStudent
        .filter((s) => (s.percent !== null && s.percent < 75) || s.missing >= 2)
        .sort((a, b) => (a.percent ?? 100) - (b.percent ?? 100));
      const hardest = lineItems
        .flatMap((lineItem) => {
          const scored = results.filter((r) => r.lineItemId === lineItem.id && r.score !== null);
          if (scored.length === 0) return [];
          const total = scored.reduce((n, r) => n + r.score!, 0);
          return [
            { lineItem, averagePercent: (total / scored.length / lineItem.pointsPossible) * 100 },
          ];
        })
        .sort((a, b) => a.averagePercent - b.averagePercent)
        .slice(0, 3)
        .map((x) => ({ ...x, averagePercent: Math.round(x.averagePercent) }));
      const missingByItem = lineItems
        .map((lineItem) => ({
          lineItem,
          missing: results.filter((r) => r.lineItemId === lineItem.id && r.status === "missing")
            .length,
        }))
        .filter((x) => x.missing > 0)
        .sort((a, b) => b.missing - a.missing);
      return { section, distribution, struggling, hardest, missingByItem };
    }),
  };
}

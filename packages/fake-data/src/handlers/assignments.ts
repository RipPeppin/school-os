import { ORPCError } from "@orpc/server";
import {
  dueAtFor,
  gradeChange,
  handsInOnline,
  hasRole,
  heldResult,
  isScheduled,
  type LineItem,
  PersonId,
} from "@school-os/contract";
import { addDays } from "../generate.ts";
import { type Helpers } from "./helpers.ts";

export function assignmentsHandlers(h: Helpers) {
  const {
    db,
    os,
    viewer,
    admin,
    stamp,
    personById,
    teachesSection,
    studentWork,
    onRegister,
    sectionFor,
    assertNotOwnChild,
    bookOf,
    assignmentMeta,
    submissions,
    periodForDue,
    assignmentOf,
    seenBy,
    lineItemFor,
    resultOf,
    resultFor,
    dueDates,
  } = h;
  const submissionOf = (lineItemId: string, studentId: PersonId) =>
    submissions.find((x) => x.lineItemId === lineItemId && x.studentId === studentId) ?? null;
  return {
    todo: os.assignments.todo.handler(({ context, input }) => {
      const view = studentWork(context, input.studentId);
      const horizon = addDays(db.today, 14);
      // From the work itself, as the server does: a student has no result until they hand in or are graded.
      return db.lineItems
        .flatMap((lineItem) => {
          const section = view.sections.find((s) => s.id === lineItem.sectionId);
          // Work scheduled for a later day stays off the to-do list until then (issue 198).
          return section && (view.seesHeld || !isScheduled(lineItem, db.today))
            ? [
                {
                  result: resultOf(lineItem.id, input.studentId),
                  lineItem: seenBy(lineItem, input.studentId),
                  section,
                },
              ]
            : [];
        })
        .map(({ result, lineItem, section }) => {
          const due = lineItem.dueAt.slice(0, 10);
          const turnedIn =
            !!result && result.status !== "notSubmitted" && result.status !== "missing";
          const state = turnedIn
            ? "done"
            : due < db.today
              ? "overdue"
              : due === db.today
                ? "dueToday"
                : "upcoming";
          // Students and parents see held scores only once posted.
          const shown =
            !result || view.seesHeld || assignmentOf(lineItem).posted ? result : heldResult(result);
          return { lineItem, section, result: shown, state } as const;
        })
        .filter((t) =>
          t.state === "overdue"
            ? t.result?.status === "missing"
            : t.lineItem.dueAt.slice(0, 10) >= db.today && t.lineItem.dueAt.slice(0, 10) <= horizon,
        )
        .sort(
          (a, b) =>
            a.lineItem.dueAt.localeCompare(b.lineItem.dueAt) ||
            a.lineItem.id.localeCompare(b.lineItem.id),
        );
    }),
    toGrade: os.assignments.toGrade.handler(({ context }) => {
      const viewing = viewer(context);
      return db.sections
        .filter((s) => teachesSection(s, viewing.id))
        .flatMap((section) =>
          db.lineItems
            .filter((li) => li.sectionId === section.id)
            .map((lineItem) => ({
              lineItem,
              section,
              waiting: db.results.filter(
                (r) =>
                  r.lineItemId === lineItem.id &&
                  r.status === "submitted" &&
                  dueAtFor(lineItem, r.studentId, dueDates()).slice(0, 10) <= db.today,
              ).length,
            })),
        )
        .filter((x) => x.waiting > 0)
        .sort(
          (a, b) =>
            a.lineItem.dueAt.localeCompare(b.lineItem.dueAt) ||
            a.lineItem.id.localeCompare(b.lineItem.id),
        );
    }),
    list: os.assignments.list.handler(({ context, input }) => {
      const section = sectionFor(context, input.sectionId);
      const { categories, lineItems, results } = bookOf(section);
      const done = new Set(["submitted", "graded", "late"]);
      // Only students on today's register count, so "turned in" never exceeds the class size.
      const register = new Set(onRegister(section));
      return {
        categories,
        students: register.size,
        assignments: lineItems.toReversed().map((li) => ({
          assignment: assignmentOf(li),
          turnedIn: results.filter(
            (r) => r.lineItemId === li.id && done.has(r.status) && register.has(r.studentId),
          ).length,
        })),
      };
    }),
    get: os.assignments.get.handler(({ context, input }) => {
      const viewing = viewer(context);
      const lineItem = lineItemFor(input.assignmentId);
      const section = db.sections.find((s) => s.id === lineItem.sectionId)!;
      const studentId = input.studentId ?? (hasRole(viewing, "student") ? viewing.id : undefined);
      if (!studentId) {
        sectionFor(context, section.id);
        return { assignment: assignmentOf(lineItem), section, submission: null, result: null };
      }
      const assignment = assignmentOf(seenBy(lineItem, studentId));
      const view = studentWork(context, studentId);
      if (!section.studentIds.includes(studentId)) throw new ORPCError("NOT_FOUND");
      if (!view.sections.includes(section)) throw new ORPCError("FORBIDDEN");
      if (!view.seesHeld && isScheduled(lineItem, db.today)) throw new ORPCError("NOT_FOUND");
      const result = resultOf(lineItem.id, studentId);
      return {
        assignment,
        section,
        submission: submissionOf(lineItem.id, studentId),
        // Staff see held scores; students and parents only once posted.
        result: result && !view.seesHeld && !assignment.posted ? heldResult(result) : result,
      };
    }),
    save: os.assignments.save.handler(({ context, input }) => {
      const section = sectionFor(context, input.sectionId, "grade");
      if (!db.categories.some((c) => c.id === input.categoryId && c.sectionId === section.id))
        throw new ORPCError("BAD_REQUEST", { message: "Pick one of the class's categories." });
      const { id, attachments, submission, assignedAt: scheduled, ...fields } = input;
      const gradingPeriodId = periodForDue(input.dueAt);
      let lineItem: LineItem;
      if (id) {
        lineItem = lineItemFor(id);
        if (lineItem.sectionId !== section.id) throw new ORPCError("NOT_FOUND");
        // A closed period's grades are read-only, so its points possible, which scale them, are too (#22).
        // Its line items stay in it, so a due date moved to an open period can't unlock the points.
        const closed = (periodId: string) =>
          db.school.gradingPeriods.some((p) => p.id === periodId && p.endsOn < db.today);
        if (
          (closed(lineItem.gradingPeriodId) && gradingPeriodId !== lineItem.gradingPeriodId) ||
          (input.pointsPossible !== lineItem.pointsPossible &&
            (closed(lineItem.gradingPeriodId) || closed(gradingPeriodId)))
        )
          throw new ORPCError("FORBIDDEN", { message: "This grade's grading period is closed." });
        // Null shows it now: a date already past stays, a later one becomes now.
        const assignedAt =
          scheduled ?? (isScheduled(lineItem, db.today) ? stamp() : lineItem.assignedAt);
        Object.assign(lineItem, fields, { gradingPeriodId, assignedAt });
      } else {
        lineItem = {
          id: `assignment-${crypto.randomUUID()}`,
          schoolId: db.school.id,
          ...fields,
          gradingPeriodId,
          assignedAt: scheduled ?? stamp(),
          source: "assignments",
        };
        db.lineItems.push(lineItem);
      }
      // New work starts held; editing keeps what the teacher chose.
      const posted = id ? assignmentOf(lineItem).posted : false;
      assignmentMeta.set(lineItem.id, { attachments, submission, posted });
      return assignmentOf(lineItem);
    }),
    submit: os.assignments.submit.handler(({ context, input }) => {
      const viewing = viewer(context);
      const lineItem = lineItemFor(input.assignmentId);
      const section = db.sections.find((s) => s.id === lineItem.sectionId)!;
      // Students from grade 6, enrolled in the class today (issue 128).
      if (
        !hasRole(viewing, "student") ||
        !handsInOnline(viewing) ||
        !onRegister(section).includes(viewing.id)
      )
        throw new ORPCError("FORBIDDEN");
      if (isScheduled(lineItem, db.today)) throw new ORPCError("NOT_FOUND");
      const assignment = assignmentOf(lineItem);
      if (assignment.submission !== "online")
        throw new ORPCError("BAD_REQUEST", { message: "This work is not handed in online." });
      const submittedAt = stamp();
      const submission = {
        lineItemId: lineItem.id,
        studentId: viewing.id,
        text: input.text,
        attachments: input.attachments,
        submittedAt,
      };
      const i = submissions.findIndex(
        (x) => x.lineItemId === lineItem.id && x.studentId === viewing.id,
      );
      if (i >= 0) submissions.splice(i, 1);
      submissions.push(submission);
      const result = resultFor(lineItem.id, viewing.id);
      if (result.status !== "graded" && result.status !== "excused")
        result.status =
          submittedAt > dueAtFor(lineItem, viewing.id, dueDates()) ? "late" : "submitted";
      result.submittedAt = submittedAt;
      return { submission, result: assignment.posted ? result : heldResult(result) };
    }),
    queue: os.assignments.queue.handler(({ context, input }) => {
      const lineItem = lineItemFor(input.assignmentId);
      const section = sectionFor(context, lineItem.sectionId);
      const entries = onRegister(section)
        .map(personById)
        .sort((a, b) => a.familyName.localeCompare(b.familyName))
        .map((student) => ({
          student,
          dueAt: dueAtFor(lineItem, student.id, dueDates()),
          submission: submissionOf(lineItem.id, student.id),
          result: resultOf(lineItem.id, student.id),
        }));
      return { assignment: assignmentOf(lineItem), section, entries };
    }),
    grade: os.assignments.grade.handler(({ context, input }) => {
      const lineItem = lineItemFor(input.assignmentId);
      const section = sectionFor(context, lineItem.sectionId, "grade");
      if (!section.studentIds.includes(input.studentId)) throw new ORPCError("NOT_FOUND");
      assertNotOwnChild(context, input.studentId);
      const result = resultFor(lineItem.id, input.studentId);
      if (result.readOnly)
        throw new ORPCError("FORBIDDEN", { message: "This grade's grading period is closed." });
      const { comment, ...change } = gradeChange(result, input, stamp());
      Object.assign(result, change);
      if (comment) result.comment = comment;
      else delete result.comment;
      return result;
    }),
    setDueDate: os.assignments.setDueDate.handler(({ context, input }) => {
      const lineItem = lineItemFor(input.assignmentId);
      const section = sectionFor(context, lineItem.sectionId, "grade");
      if (!section.studentIds.includes(input.studentId)) throw new ORPCError("NOT_FOUND");
      assertNotOwnChild(context, input.studentId);
      const own = (d: { lineItemId: string; studentId: string }) =>
        d.lineItemId === lineItem.id && d.studentId === input.studentId;
      const before = db.dueDates.find(own)?.dueAt ?? null;
      if (before !== input.dueAt)
        db.auditLog.push({
          id: `audit-${db.auditLog.length + 1}`,
          schoolId: db.school.id,
          at: admin.stamp(),
          actorId: viewer(context).id,
          action: "dueDate.changed",
          subjectId: input.studentId,
          assignmentId: lineItem.id,
          before,
          after: input.dueAt,
        });
      db.dueDates = db.dueDates.filter((d) => !own(d));
      if (input.dueAt)
        db.dueDates.push({
          lineItemId: lineItem.id,
          studentId: input.studentId,
          dueAt: input.dueAt,
        });
      return { dueAt: dueAtFor(lineItem, input.studentId, dueDates()) };
    }),
    setPosted: os.assignments.setPosted.handler(({ context, input }) => {
      const lineItem = lineItemFor(input.assignmentId);
      sectionFor(context, lineItem.sectionId, "grade");
      const { lineItem: _li, ...meta } = assignmentOf(lineItem);
      assignmentMeta.set(lineItem.id, { ...meta, posted: input.posted });
      return assignmentOf(lineItem);
    }),
    copy: os.assignments.copy.handler(({ context, input }) => {
      const source = lineItemFor(input.assignmentId);
      // Only from a class the viewer teaches, or any for the principal; the office only reads (issue 198).
      sectionFor(context, source.sectionId, "grade");
      const section = sectionFor(context, input.sectionId, "grade");
      const { attachments, submission } = assignmentOf(source);
      if (submission === "quiz" || submission === "discussion")
        throw new ORPCError("BAD_REQUEST", { message: "Quizzes and discussions can't be copied." });
      // The class's category of the same name, else its first.
      const name = db.categories.find((c) => c.id === source.categoryId)?.name;
      const categories = db.categories.filter((c) => c.sectionId === section.id);
      const category = categories.find((c) => c.name === name) ?? categories[0];
      if (!category)
        throw new ORPCError("BAD_REQUEST", { message: "That class has no categories." });
      const lineItem: LineItem = {
        ...source,
        id: `assignment-${crypto.randomUUID()}`,
        sectionId: section.id,
        categoryId: category.id,
        assignedAt: isScheduled(source, db.today) ? source.assignedAt : stamp(),
        source: "assignments",
      };
      db.lineItems.push(lineItem);
      // Held like new work; students' own due dates stay with the original.
      assignmentMeta.set(lineItem.id, { attachments, submission, posted: false });
      return assignmentOf(lineItem);
    }),
  };
}

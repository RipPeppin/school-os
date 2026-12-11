import { ORPCError } from "@orpc/server";
import {
  dueAtFor,
  inQuizOrder,
  isPrincipal,
  isScheduled,
  markQuiz,
  practiceLayout,
  quizPoints,
  shownQuestions,
  type PersonId,
  type ShownUnitItem,
  type UnitItem,
} from "@school-os/contract";
import { type FakeContext, type Helpers } from "./helpers.ts";

export function unitsHandlers(h: Helpers) {
  const { db, os, viewer, childrenOf, teachesSection, sectionFor, enrolledToday, dueDates } = h;
  /** A class whose content this viewer may change: its teacher, or the principal. */
  const teacherSection = (context: FakeContext, sectionId: string) => {
    const viewing = viewer(context);
    const section = db.sections.find((s) => s.id === sectionId);
    if (!section) throw new ORPCError("NOT_FOUND");
    if (!teachesSection(section, viewing.id) && !isPrincipal(viewing))
      throw new ORPCError("FORBIDDEN");
    return section;
  };
  const openUnit = (context: FakeContext, id: string) => {
    const unit = db.units.find((u) => u.id === id);
    if (!unit) throw new ORPCError("NOT_FOUND");
    teacherSection(context, unit.sectionId);
    return unit;
  };
  /** A unit item as people read it: linked work gets its current title; deleted work drops out. */
  const showUnitItem = (item: UnitItem, staff: boolean, studentId?: PersonId): ShownUnitItem[] => {
    if (item.kind === "assignment") {
      const work = db.lineItems.find((li) => li.id === item.assignmentId);
      // Work scheduled for a later day is staff-only until then (issue 198).
      if (!work || (!staff && isScheduled(work, db.today))) return [];
      // A student reads their own due date (issue 197).
      const dueAt = studentId ? dueAtFor(work, studentId, dueDates()) : work.dueAt;
      return [{ ...item, title: work.title, dueAt }];
    }
    if (item.kind === "discussion") {
      // Parents read no discussions, so links to them drop out for parents.
      const discussion =
        (staff || studentId) && db.discussions.find((d) => d.id === item.discussionId);
      return discussion ? [{ ...item, title: discussion.title }] : [];
    }
    if (item.kind === "practice") {
      const shown = shownQuestions(item.questions, practiceLayout(item.questions));
      return [{ ...item, questions: staff ? item.questions : null, shown }];
    }
    return [item];
  };
  /** A class whose content this viewer may read: its staff, its students and their parents. */
  const readerSection = (context: FakeContext, sectionId: string) => {
    const viewing = viewer(context);
    const section = db.sections.find((s) => s.id === sectionId);
    if (!section) throw new ORPCError("NOT_FOUND");
    const family = [viewing.id, ...childrenOf(viewing.id).map((c) => c.id)];
    // Only today's students and their parents read as family; a former student's family reads nothing.
    const staff = !family.some((id) => enrolledToday(section, id));
    if (staff) sectionFor(context, section.id);
    return { section, staff };
  };
  return {
    list: os.units.list.handler(({ context, input }) => {
      // Hidden units are staff-only.
      const { section, staff } = readerSection(context, input.sectionId);
      const viewing = viewer(context);
      const student = enrolledToday(section, viewing.id) ? viewing.id : undefined;
      return db.units
        .filter((u) => u.sectionId === section.id && (staff || !u.hidden))
        .map((u) => ({ ...u, items: u.items.flatMap((i) => showUnitItem(i, staff, student)) }));
    }),
    save: os.units.save.handler(({ context, input }) => {
      const section = teacherSection(context, input.sectionId);
      const linked = input.items.flatMap((item): (string | undefined)[] =>
        item.kind === "assignment"
          ? [db.lineItems.find((li) => li.id === item.assignmentId)?.sectionId]
          : item.kind === "discussion"
            ? [db.discussions.find((d) => d.id === item.discussionId)?.sectionId]
            : [],
      );
      if (linked.some((sectionId) => sectionId !== section.id))
        throw new ORPCError("BAD_REQUEST", { message: "Link only this class's work." });
      const { id, ...fields } = input;
      const existing = id ? openUnit(context, id) : undefined;
      if (existing && existing.sectionId !== section.id)
        throw new ORPCError("BAD_REQUEST", { message: "A unit stays in its class." });
      if (existing) return Object.assign(existing, fields);
      const unit = {
        ...fields,
        id: `unit-${db.units.length + 1}-${Date.now().toString(36)}`,
        schoolId: section.schoolId,
        sectionId: section.id,
      };
      db.units.push(unit);
      return unit;
    }),
    move: os.units.move.handler(({ context, input }) => {
      const unit = openUnit(context, input.id);
      const siblings = db.units.filter((u) => u.sectionId === unit.sectionId);
      const other = siblings[siblings.indexOf(unit) + (input.direction === "up" ? -1 : 1)];
      if (other) {
        const [a, b] = [db.units.indexOf(unit), db.units.indexOf(other)];
        [db.units[a], db.units[b]] = [other, unit];
      }
      return { ok: true };
    }),
    delete: os.units.delete.handler(({ context, input }) => {
      const unit = openUnit(context, input.id);
      db.units.splice(db.units.indexOf(unit), 1);
      return { ok: true };
    }),
    practice: os.units.practice.handler(({ context, input }) => {
      const unit = db.units.find((u) => u.id === input.id);
      if (!unit) throw new ORPCError("NOT_FOUND");
      const { staff } = readerSection(context, unit.sectionId);
      const item = unit.items.find((i) => i.kind === "practice" && i.id === input.item);
      if ((unit.hidden && !staff) || item?.kind !== "practice") throw new ORPCError("NOT_FOUND");
      const { questions } = item;
      const layout = practiceLayout(questions);
      // Answers to questions the teacher has since moved or changed would be marked against others.
      const shownIds = layout.order.map((i) => questions[i]?.id);
      if (
        input.questionIds.length !== shownIds.length ||
        input.questionIds.some((id, k) => id !== shownIds[k])
      )
        throw new ORPCError("BAD_REQUEST", {
          message: "This practice quiz has changed. Reload it to see the new questions.",
        });
      const answers = inQuizOrder(questions, layout, input.answers);
      if (!answers)
        throw new ORPCError("BAD_REQUEST", { message: "Answer each question shown, once." });
      // Practice stores nothing: no attempt, no result, so it never reaches the gradebook (issue 207).
      const { right, points } = markQuiz(questions, answers);
      return {
        right: right.map((r) => r === true),
        score: points.reduce<number>((sum, p) => sum + (p ?? 0), 0),
        total: quizPoints(questions),
      };
    }),
    syllabus: os.units.syllabus.handler(({ context, input }) => {
      const { section } = readerSection(context, input.sectionId);
      return { body: db.syllabi.find((s) => s.sectionId === section.id)?.body ?? null };
    }),
    saveSyllabus: os.units.saveSyllabus.handler(({ context, input }) => {
      const section = teacherSection(context, input.sectionId);
      const existing = db.syllabi.find((s) => s.sectionId === section.id);
      if (existing) existing.body = input.body;
      else db.syllabi.push({ sectionId: section.id, body: input.body });
      return { ok: true };
    }),
  };
}

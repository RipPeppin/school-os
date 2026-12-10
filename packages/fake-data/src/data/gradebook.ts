// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { type LineItem, type Result, PersonId } from "@school-os/contract";
import { type Random } from "../random.ts";
import { SCHOOL_ID, TODAY, addDays, at } from "./base.ts";

export function resultFor(
  rnd: Random,
  item: LineItem,
  studentId: PersonId,
  dueOn: string,
  skill: number,
  missRate: number,
): Result {
  const base = {
    id: `${item.id}-${studentId}`,
    schoolId: SCHOOL_ID,
    lineItemId: item.id,
    studentId,
    submittedAt: null,
    gradedAt: null,
  };
  const daysPast = (Date.parse(TODAY) - Date.parse(dueOn)) / 86_400_000;
  if (daysPast < 0) {
    return rnd.chance(0.15)
      ? {
          ...base,
          status: "submitted",
          score: null,
          submittedAt: at(TODAY, 7 * 60),
        }
      : { ...base, status: "notSubmitted", score: null };
  }
  const score = Math.round(
    Math.min(1, Math.max(0.3, skill + rnd.normal() * 0.07)) * item.pointsPossible,
  );
  const submittedAt = at(dueOn, 20 * 60);
  if (daysPast <= 2) {
    if (rnd.chance(missRate)) return { ...base, status: "missing", score: null };
    return rnd.chance(0.8)
      ? { ...base, status: "submitted", score: null, submittedAt }
      : {
          ...base,
          status: "graded",
          score,
          submittedAt,
          gradedAt: at(TODAY, 8 * 60),
        };
  }
  const roll = rnd.next();
  if (roll < missRate) return { ...base, status: "missing", score: null };
  if (roll < missRate + 0.01) return { ...base, status: "excused", score: null };
  const gradedAt = at(addDays(dueOn, 2), 16 * 60);
  if (roll < missRate + 0.05)
    return {
      ...base,
      status: "late",
      score: Math.round(score * 0.9),
      submittedAt: at(addDays(dueOn, 1), 9 * 60),
      gradedAt,
    };
  return {
    ...base,
    status: "graded",
    score,
    submittedAt,
    gradedAt,
    comment: score / item.pointsPossible > 0.95 && rnd.chance(0.3) ? "Excellent work!" : undefined,
  };
}

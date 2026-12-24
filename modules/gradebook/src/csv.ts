import {
  countedScore,
  type DueDate,
  type GradingRules,
  type LineItem,
  type Person,
  type Result,
} from "@school-os/contract";
import { toCsv } from "@school-os/contract";

type ClassGrades = {
  lineItems: LineItem[];
  students: Person[];
  /** Left during the running period: they have grades to copy too (issue 947). */
  left?: Person[] | undefined;
  results: Result[];
  averages: Record<string, number | null>;
  overrides: Record<string, number>;
  rules: GradingRules;
  dueDates: DueDate[];
};

/**
 * A quarter's grades as CSV, one row per student, so teachers copy them into School Pro instead of
 * retyping them (issue 129). Scores are written as they count, after late penalties and the missing
 * score (issue 204); missing work that counts as zero and excused work are written as such; ungraded
 * work is blank.
 * shortcut: School Pro's import format is still unknown (#17); match its columns once we have it.
 */
export function gradesCsv(grades: ClassGrades, letter: (percent: number | null) => string | null) {
  const byKey = new Map(grades.results.map((r) => [`${r.lineItemId}:${r.studentId}`, r]));
  const cellFor = (item: LineItem, r: Result | undefined) => {
    if (!r) return "";
    if (r.status === "excused") return r.status;
    const counted = countedScore(r, item, grades.rules, grades.dueDates);
    return r.status === "missing" && !counted ? r.status : (counted ?? "");
  };
  return toCsv([
    [
      "student_id",
      "family_name",
      "given_name",
      ...grades.lineItems.map((item) => `${item.title} (${item.pointsPossible})`),
      "percent",
      "letter",
    ],
    ...[...grades.students, ...(grades.left ?? [])].map((s) => {
      const average = grades.overrides[s.id] ?? grades.averages[s.id] ?? null;
      return [
        s.id,
        s.familyName,
        s.givenName,
        ...grades.lineItems.map((item) => cellFor(item, byKey.get(`${item.id}:${s.id}`))),
        average ?? "",
        letter(average) ?? "",
      ];
    }),
  ]);
}

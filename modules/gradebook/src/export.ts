import {
  letterFor,
  type LineItem,
  type Person,
  type Result,
  type School,
} from "@school-os/contract";
import { toCsv } from "@school-os/ui/lib/csv";

type ClassGrades = {
  lineItems: Pick<LineItem, "id" | "title" | "pointsPossible">[];
  students: Pick<Person, "id" | "givenName" | "familyName">[];
  results: Pick<Result, "lineItemId" | "studentId" | "score" | "status">[];
  averages: Record<string, number | null>;
};

// shortcut: a plain CSV, one column per piece of work, because School Pro's import format is still unknown (#17); match its columns once #17 answers.
/** A class's grades as CSV for copying into School Pro: one row per student, one column per piece of work. */
export function gradesCsv(grades: ClassGrades, scale: School["scoreScale"]) {
  const cellFor = (r: ClassGrades["results"][number] | undefined) =>
    r?.score ?? (r?.status === "missing" || r?.status === "excused" ? r.status : null);
  return toCsv([
    [
      "student_id",
      "family_name",
      "given_name",
      ...grades.lineItems.map((item) => `${item.title} (${item.pointsPossible})`),
      "percent",
      "letter",
    ],
    ...grades.students.map((s) => {
      const percent = grades.averages[s.id] ?? null;
      return [
        s.id,
        s.familyName,
        s.givenName,
        ...grades.lineItems.map((item) =>
          cellFor(grades.results.find((r) => r.lineItemId === item.id && r.studentId === s.id)),
        ),
        percent,
        letterFor(percent, scale),
      ];
    }),
  ]);
}

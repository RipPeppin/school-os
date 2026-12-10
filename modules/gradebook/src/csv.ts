import type { LineItem, Person, Result } from "@school-os/contract";

type Book = {
  lineItems: LineItem[];
  students: Person[];
  results: Result[];
  averages: Record<string, number | null>;
};

/**
 * A quarter's grades as CSV, one row per student, so teachers copy them into School Pro instead of
 * retyping them (issue 129). Missing and excused work is written as such; ungraded work is blank.
 * shortcut: School Pro's import format is still unknown (#17); match its columns once we have it.
 */
export function gradesCsv(book: Book, letter: (percent: number | null) => string | null) {
  const cell = (v: string | number) => `"${String(v).replaceAll('"', '""')}"`;
  const byKey = new Map(book.results.map((r) => [`${r.lineItemId}:${r.studentId}`, r]));
  const score = (r: Result | undefined) =>
    r?.status === "missing" || r?.status === "excused" ? r.status : (r?.score ?? "");
  return [
    [
      "student_id",
      "family_name",
      "given_name",
      ...book.lineItems.map((li) => `${li.title} (${li.pointsPossible})`),
      "percent",
      "letter",
    ],
    ...book.students.map((s) => {
      const average = book.averages[s.id] ?? null;
      return [
        s.id,
        s.familyName,
        s.givenName,
        ...book.lineItems.map((li) => score(byKey.get(`${li.id}:${s.id}`))),
        average ?? "",
        letter(average) ?? "",
      ];
    }),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}

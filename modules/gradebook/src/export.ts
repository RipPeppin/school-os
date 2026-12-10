import {
  letterFor,
  type LineItem,
  type Person,
  type Result,
  type School,
} from "@school-os/contract";

type Book = {
  lineItems: Pick<LineItem, "id" | "title" | "pointsPossible">[];
  students: Pick<Person, "id" | "givenName" | "familyName">[];
  results: Pick<Result, "lineItemId" | "studentId" | "score" | "status">[];
  averages: Record<string, number | null>;
};

// shortcut: a plain CSV, one column per piece of work, because School Pro's import format is still unknown (#17); match its columns once #17 answers.
/** A class's grades as CSV for copying into School Pro: one row per student, one column per piece of work. */
export function gradesCsv(book: Book, scale: School["scoreScale"]) {
  const cell = (v: string | number | null) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const mark = (r: Book["results"][number] | undefined) =>
    r?.score ?? (r?.status === "missing" || r?.status === "excused" ? r.status : null);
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
      const percent = book.averages[s.id] ?? null;
      return [
        s.id,
        s.familyName,
        s.givenName,
        ...book.lineItems.map((li) =>
          mark(book.results.find((r) => r.lineItemId === li.id && r.studentId === s.id)),
        ),
        percent,
        letterFor(percent, scale),
      ];
    }),
  ]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}

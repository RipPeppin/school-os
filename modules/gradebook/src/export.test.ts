import { describe, expect, it } from "vitest";

import { gradesCsv } from "./export.ts";

const item = (id: string, title: string, pointsPossible: number) => ({ id, title, pointsPossible });
const person = (id: string, givenName: string, familyName: string) => ({
  id,
  givenName,
  familyName,
});
const result = (
  lineItemId: string,
  studentId: string,
  score: number | null,
  status: "graded" | "missing",
) => ({ lineItemId, studentId, score, status });

describe("gradesCsv", () => {
  it("writes one row per student: each score, missing and excused marks, then the average and letter", () => {
    const csv = gradesCsv(
      {
        lineItems: [item("a", 'Quiz "1"', 10), item("b", "Essay", 20)],
        students: [person("s1", "Amal", "Haddad"), person("s2", "Omar", "Saleh")],
        results: [result("a", "s1", 9, "graded"), result("b", "s1", null, "missing")],
        averages: { s1: 45, s2: null },
      },
      [
        { label: "A", min: 90 },
        { label: "F", min: 0 },
      ],
    );
    expect(csv.split("\r\n")).toEqual([
      '"student_id","family_name","given_name","Quiz ""1"" (10)","Essay (20)","percent","letter"',
      '"s1","Haddad","Amal","9","missing","45","F"',
      '"s2","Saleh","Omar","","","",""',
    ]);
  });
});

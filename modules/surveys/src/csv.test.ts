import type { SurveyQuestion } from "@school-os/contract";
import { describe, expect, it } from "vitest";
import { resultsCsv } from "./csv.ts";

const questions: SurveyQuestion[] = [
  { kind: "agree", text: "I feel safe." },
  { kind: "choice", text: "Best day?", options: ["Mon", "Fri"] },
  { kind: "long", text: "Anything else?" },
  { kind: "short", text: "Club?" },
];
const labels = {
  agree: ["SD", "D", "N", "A", "SA"],
  written: "Written answers aren't exported",
  hidden: "Hidden",
};

describe("resultsCsv", () => {
  it("writes counts and percentages, and never a written answer", () => {
    const csv = resultsCsv(
      questions,
      [
        { kind: "counts", answered: 8, counts: [0, 1, 1, 2, 4] },
        { kind: "counts", answered: 6, counts: [2, 4] },
        { kind: "texts", answered: 5, texts: ["my name is Sam", "a", "b", "c", "d"] },
        { kind: "hidden" },
      ],
      labels,
    );
    expect(csv).not.toContain("Sam");
    expect(csv.split("\r\n")).toEqual([
      '"question_number","question","answer","count","percent"',
      '"1","I feel safe.","SD","0","0"',
      '"1","I feel safe.","D","1","13"',
      '"1","I feel safe.","N","1","13"',
      '"1","I feel safe.","A","2","25"',
      '"1","I feel safe.","SA","4","50"',
      '"2","Best day?","Mon","2","33"',
      '"2","Best day?","Fri","4","67"',
      '"3","Anything else?","Written answers aren\'t exported","5",""',
      '"4","Club?","Hidden","",""',
    ]);
  });
});

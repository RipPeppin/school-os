// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { type Section, type Rubric } from "@school-os/contract";

/** A rubric on Geometry's "Graphing" homework (10 points, due after today), so Layla sees it. */
export function buildRubrics(sections: Section[]): Rubric[] {
  const geometry = sections.find((s) => s.courseName === "Geometry")!;
  const levels = (best: number, part: number, labels: [string, string, string]) =>
    labels.map((title, i) => ({ title, points: [best, part, 0][i]! }));
  return [
    {
      assignmentId: `${geometry.id}-item-10`,
      criteria: [
        { title: "Points plotted correctly", levels: levels(4, 2, ["All", "Most", "Few"]) },
        { title: "Axes labelled", levels: levels(3, 1, ["Both, with units", "One", "Neither"]) },
        { title: "Working shown", levels: levels(3, 1, ["Clear", "Some", "None"]) },
      ],
    },
  ];
}

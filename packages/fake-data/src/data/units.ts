// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import {
  type LineItem,
  type RichText,
  type Section,
  type Unit,
  type UnitItem,
} from "@school-os/contract";
import { SCHOOL_ID, TODAY, doc } from "./base.ts";

/** Units in the demo teacher's Geometry (grade 10, so Layla sees them) and Algebra I classes. */
export function buildUnits(sections: Section[], lineItems: LineItem[]): Unit[] {
  const course = (name: string) => sections.find((s) => s.courseName === name)!;
  const nextWork = (section: Section) =>
    lineItems
      .filter((li) => li.sectionId === section.id && li.dueAt >= TODAY)
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt))[0]!;
  const geometry = course("Geometry");
  const algebra = course("Algebra I");
  const unit = (
    section: Section,
    n: number,
    title: string,
    hidden: boolean,
    items: UnitItem[],
  ) => ({
    id: `unit-${section.id}-${n}`,
    schoolId: SCHOOL_ID,
    sectionId: section.id,
    title,
    hidden,
    items,
  });
  return [
    unit(geometry, 1, "Unit 4: Triangles and congruence", false, [
      {
        kind: "page",
        title: "What we will learn",
        body: doc(
          "This unit covers **congruent triangles**: SSS, SAS, ASA and AAS, and how to write a two-column proof.",
          "Bring a ruler and a protractor to every class this unit.",
        ),
      },
      {
        kind: "attachment",
        attachment: { kind: "link", url: "https://www.geogebra.org/geometry" },
      },
      { kind: "assignment", assignmentId: nextWork(geometry).id },
      {
        kind: "practice",
        id: "practice-congruence",
        title: "Practice: congruence shortcuts",
        questions: [
          {
            kind: "choice",
            id: "pq-1",
            prompt:
              "Two sides and the angle between them match. Which shortcut proves the triangles congruent?",
            points: 1,
            options: ["SSS", "SAS", "ASA", "SSA"],
            correct: [1],
          },
          {
            kind: "trueFalse",
            id: "pq-2",
            prompt: "SSA always proves two triangles congruent.",
            points: 1,
            correct: false,
          },
          {
            kind: "matching",
            id: "pq-3",
            prompt: "Match each shortcut to what it needs.",
            points: 1,
            pairs: [
              { left: "SSS", right: "Three sides" },
              { left: "ASA", right: "Two angles and the side between them" },
              { left: "AAS", right: "Two angles and a side not between them" },
            ],
          },
        ],
      },
    ]),
    unit(geometry, 2, "Unit 5: Similarity", true, [
      { kind: "page", title: "Coming after the break", body: doc("Notes go up in January.") },
    ]),
    unit(algebra, 1, "Unit 3: Linear equations", false, [
      {
        kind: "page",
        title: "Slope and intercept",
        body: doc(
          "In y = mx + b, **m** is the slope: how much y changes when x goes up by one. **b** is where the line crosses the y-axis.",
        ),
      },
      { kind: "discussion", discussionId: "disc-algebra-real-life" },
      { kind: "assignment", assignmentId: nextWork(algebra).id },
    ]),
  ];
}

/** The Geometry syllabus, so its students and parents have one to read (issue 202). */
export function buildSyllabi(sections: Section[]): { sectionId: string; body: RichText }[] {
  const geometry = sections.find((s) => s.courseName === "Geometry")!;
  return [
    {
      sectionId: geometry.id,
      body: doc(
        "**What we study:** congruence, similarity, right triangles, circles and area, through proofs and problems.",
        "**Grading:** homework 20%, quizzes 30%, unit tests 50%. Late work loses 10% a day, up to five days.",
        "**Bring every day:** a notebook, a pencil, a ruler and a protractor.",
      ),
    },
  ];
}

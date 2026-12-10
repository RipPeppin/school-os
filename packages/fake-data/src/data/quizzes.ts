// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { type Category, type LineItem, type Section, type Quiz } from "@school-os/contract";
import { SCHOOL_ID, TODAY, Q2 } from "./base.ts";

/** One Geometry quiz, open to Layla (grade 10), with no attempts yet. */
export function buildQuiz(sections: Section[], categories: Category[]) {
  const geometry = sections.find((s) => s.courseName === "Geometry")!;
  const category = categories.find((c) => c.sectionId === geometry.id && c.name === "Quizzes")!;
  const lineItem: LineItem = {
    id: `${geometry.id}-quiz-1`,
    schoolId: SCHOOL_ID,
    sectionId: geometry.id,
    categoryId: category.id,
    gradingPeriodId: Q2.id,
    title: "Triangle basics",
    kind: "quiz",
    description: "Ten minutes. You can take it twice; your best score counts.",
    assignedAt: `${TODAY}T08:00:00`,
    dueAt: "2026-12-18T23:59:00",
    pointsPossible: 5,
    source: "assignments",
  };
  const quiz: Quiz = {
    assignmentId: lineItem.id,
    attempts: 2,
    timeLimit: 10,
    shuffle: true,
    oneAtATime: false,
    accessCode: null,
    accommodations: [],
    questions: [
      {
        kind: "choice",
        prompt: "The angles of a triangle add up to how many degrees?",
        points: 1,
        options: ["90", "180", "360"],
        correct: [1],
      },
      {
        kind: "choice",
        prompt: "Which of these prove two triangles congruent?",
        points: 2,
        options: ["SSS", "SAS", "AAA", "SSA"],
        correct: [0, 1],
      },
      {
        kind: "trueFalse",
        prompt: "Every equilateral triangle is isosceles.",
        points: 1,
        correct: true,
      },
      {
        kind: "number",
        prompt: "A right triangle has legs 3 and 4. How long is the hypotenuse?",
        points: 1,
        answer: 5,
        tolerance: 0,
      },
    ],
  };
  return { lineItem, quiz };
}

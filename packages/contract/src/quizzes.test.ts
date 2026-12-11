import { describe, expect, it } from "vitest";
import {
  QuizDraft,
  capLog,
  forStudent,
  inQuizOrder,
  layoutFor,
  markQuiz,
  overTime,
  quizStats,
  shownQuestions,
  type QuizQuestion,
} from "./quizzes.ts";

const questions: QuizQuestion[] = [
  { kind: "choice", id: "q1", prompt: "2 + 2?", points: 1, options: ["3", "4"], correct: [1] },
  {
    kind: "choice",
    id: "q2",
    prompt: "Primes?",
    points: 2,
    options: ["2", "3", "4"],
    correct: [0, 1],
  },
  { kind: "trueFalse", id: "q3", prompt: "A square is a rectangle.", points: 1, correct: true },
  {
    kind: "short",
    id: "q4",
    prompt: "Capital of Egypt?",
    points: 1,
    accepted: ["Cairo", "القاهرة"],
  },
  { kind: "number", id: "q5", prompt: "Half of 7.5?", points: 1, answer: 3.75, tolerance: 0.01 },
];

describe("markQuiz", () => {
  it("gives full points for right answers, ignoring case and spaces in short answers", () => {
    const { score, right } = markQuiz(questions, [
      { kind: "choice", picked: [1] },
      { kind: "choice", picked: [1, 0] },
      { kind: "trueFalse", value: true },
      { kind: "short", text: "  cAIRO " },
      { kind: "number", value: 3.751 },
    ]);
    expect(right).toEqual([true, true, true, true, true]);
    expect(score).toBe(6);
  });

  it("needs every right option, and counts missing or wrong answers as zero", () => {
    const { score, right } = markQuiz(questions, [
      { kind: "choice", picked: [0] },
      { kind: "choice", picked: [0] },
      { kind: "trueFalse", value: null },
      { kind: "short", text: "" },
    ]);
    expect(right).toEqual([false, false, false, false, false]);
    expect(score).toBe(0);
  });

  it("hides the right answers from students", () => {
    const shown = forStudent(questions);
    expect(JSON.stringify(shown)).not.toMatch(/correct|accepted|Cairo|3\.75/);
    expect(shown[1]).toMatchObject({ kind: "choice", multiple: true });
  });

  it("refuses two questions with one ID (issue 307)", () => {
    const twice = [questions[0], questions[0]];
    expect(QuizDraft.safeParse({ assignmentId: "a", questions: twice, attempts: 1 }).success).toBe(
      false,
    );
  });

  it("refuses a right answer that isn't one of the options", () => {
    const bad = {
      kind: "choice",
      id: "q6",
      prompt: "?",
      points: 1,
      options: ["a", "b"],
      correct: [2],
    };
    expect(QuizDraft.safeParse({ assignmentId: "a", questions: [bad], attempts: 1 }).success).toBe(
      false,
    );
  });
});

describe("shuffled attempts", () => {
  // Fisher-Yates with a "random" of 0 moves each list's first item to the end.
  const first = () => 0;

  it("keeps the teacher's order when shuffle is off", () => {
    const layout = layoutFor(questions, false);
    expect(layout.order).toEqual([0, 1, 2, 3, 4]);
    expect(shownQuestions(questions, layout)).toEqual(forStudent(questions));
  });

  it("shuffles questions and options, and marks answers given in the shown order", () => {
    const layout = layoutFor(questions, true, first);
    const shown = shownQuestions(questions, layout);
    expect(shown.map((q) => q.prompt)).toEqual([
      "Primes?",
      "A square is a rectangle.",
      "Capital of Egypt?",
      "Half of 7.5?",
      "2 + 2?",
    ]);
    expect(shown[0]).toMatchObject({ options: ["3", "4", "2"], multiple: true });
    const answers = inQuizOrder(questions, layout, [
      { kind: "choice", picked: [0, 2] },
      { kind: "trueFalse", value: true },
      { kind: "short", text: "Cairo" },
      { kind: "number", value: 3.75 },
      { kind: "choice", picked: [0] },
    ]);
    expect(answers && markQuiz(questions, answers).score).toBe(6);
  });

  it("refuses answers that don't fit what was shown", () => {
    const layout = layoutFor(questions, false);
    const fits = [
      { kind: "choice" as const, picked: [1] },
      { kind: "choice" as const, picked: [0] },
      { kind: "trueFalse" as const, value: true },
      { kind: "short" as const, text: "" },
      { kind: "number" as const, value: null },
    ];
    expect(inQuizOrder(questions, layout, fits)).not.toBeNull();
    expect(inQuizOrder(questions, layout, fits.slice(1))).toBeNull();
    expect(
      inQuizOrder(questions, layout, [{ kind: "choice", picked: [2] }, ...fits.slice(1)]),
    ).toBeNull();
    expect(
      inQuizOrder(questions, layout, [...fits.slice(0, 4), { kind: "short", text: "5" }]),
    ).toBeNull();
  });
});

describe("matching, fill in the blank and essay", () => {
  const more: QuizQuestion[] = [
    {
      kind: "matching",
      id: "q12",
      prompt: "Match the capitals.",
      points: 2,
      pairs: [
        { left: "Egypt", right: "Cairo" },
        { left: "Jordan", right: "Amman" },
        { left: "Oman", right: "Muscat" },
      ],
    },
    {
      kind: "blank",
      id: "q7",
      prompt: "___ plus ___ is four.",
      points: 1,
      blanks: [["two", "2"], ["2"]],
    },
    { kind: "essay", id: "q8", prompt: "Why?", points: 3 },
  ];
  const first = () => 0;

  it("marks matching and blanks itself, and holds the score until essays have points", () => {
    const answers = [
      { kind: "matching" as const, picked: [0, 1, 2] },
      { kind: "blank" as const, texts: [" TWO ", "2"] },
      { kind: "essay" as const, text: "Because." },
    ];
    expect(markQuiz(more, answers)).toEqual({
      score: null,
      right: [true, true, null],
      points: [2, 1, null],
    });
    expect(markQuiz(more, answers, new Map([["q8", 1.5]]))).toMatchObject({ score: 4.5 });
  });

  it("needs every pair and every blank", () => {
    const { right } = markQuiz(more, [
      { kind: "matching", picked: [0, 2, 1] },
      { kind: "blank", texts: ["two"] },
      { kind: "essay", text: "" },
    ]);
    expect(right).toEqual([false, false, null]);
  });

  it("always shuffles the right-hand items, and maps picks back", () => {
    const layout = layoutFor(more, false, first);
    const shown = shownQuestions(more, layout);
    expect(shown[0]).toMatchObject({
      lefts: ["Egypt", "Jordan", "Oman"],
      rights: ["Amman", "Muscat", "Cairo"],
    });
    expect(JSON.stringify(forStudent(more))).not.toMatch(/blanks|pairs|"two"/);
    const answers = inQuizOrder(more, layout, [
      { kind: "matching", picked: [2, 0, null] },
      { kind: "blank", texts: ["2", "2"] },
      { kind: "essay", text: "" },
    ]);
    expect(answers?.[0]).toEqual({ kind: "matching", picked: [0, 1, null] });
    expect(
      inQuizOrder(more, layout, [{ kind: "matching", picked: [3] }, ...(answers ?? []).slice(1)]),
    ).toBeNull();
  });

  it("needs as many answer lists as blanks in the prompt", () => {
    const bad = {
      kind: "blank",
      id: "q9",
      prompt: "One ___ only.",
      points: 1,
      blanks: [["a"], ["b"]],
    };
    expect(QuizDraft.safeParse({ assignmentId: "a", questions: [bad], attempts: 1 }).success).toBe(
      false,
    );
  });
});

describe("quizStats", () => {
  const more: QuizQuestion[] = [
    ...questions,
    { kind: "blank", id: "q10", prompt: "___ + ___ = 4", points: 1, blanks: [["2"], ["2"]] },
    { kind: "essay", id: "q11", prompt: "Why?", points: 5 },
  ];
  const take = (answers: Parameters<typeof markQuiz>[1], essay?: number, taken = more) => ({
    questionIds: taken.map((q) => q.id),
    answers,
    ...markQuiz(taken, answers, essay === undefined ? new Map() : new Map([["q11", essay]])),
  });

  it("counts right answers and the wrong answer given most, per kind", () => {
    const stats = quizStats(more, [
      take([
        { kind: "choice", picked: [0] },
        { kind: "choice", picked: [0, 2] },
        { kind: "trueFalse", value: false },
        { kind: "short", text: "Giza " },
        { kind: "number", value: 4 },
        { kind: "blank", texts: ["1", "3"] },
        { kind: "essay", text: "Because." },
      ]),
      take(
        [
          { kind: "choice", picked: [1] },
          { kind: "choice", picked: [2] },
          { kind: "trueFalse", value: true },
          { kind: "short", text: "giza" },
          { kind: "number", value: null },
          { kind: "blank", texts: ["2", "2"] },
          { kind: "essay", text: "So." },
        ],
        3,
      ),
    ]);
    expect(stats).toEqual({
      students: 2,
      questions: [
        { kind: "auto", answered: 2, right: 1, wrong: { answer: "3", count: 1 } },
        { kind: "auto", answered: 2, right: 0, wrong: { answer: "4", count: 2 } },
        { kind: "auto", answered: 2, right: 1, wrong: null },
        { kind: "auto", answered: 2, right: 0, wrong: { answer: "giza", count: 2 } },
        { kind: "auto", answered: 2, right: 0, wrong: { answer: "4", count: 1 } },
        { kind: "auto", answered: 2, right: 1, wrong: { answer: "1 / 3", count: 1 } },
        { kind: "essay", marked: 1, unmarked: 1 },
      ],
    });
  });

  it("matches questions by ID after a reorder, a delete, an addition and a change of kind (issue 307)", () => {
    const [two, primes, square] = questions;
    const attempt = take(
      [
        { kind: "choice", picked: [1] },
        { kind: "choice", picked: [2] },
        { kind: "trueFalse", value: true },
      ],
      undefined,
      [two!, primes!, square!],
    );
    // Now: primes first, 2 + 2 deleted, the true/false retyped as short, one new question.
    const now: QuizQuestion[] = [
      primes!,
      { kind: "short", id: "q3", prompt: "Name a rectangle.", points: 1, accepted: ["square"] },
      { kind: "trueFalse", id: "new", prompt: "New?", points: 1, correct: true },
    ];
    expect(quizStats(now, [attempt]).questions).toEqual([
      { kind: "auto", answered: 1, right: 0, wrong: { answer: "4", count: 1 } },
      { kind: "auto", answered: 0, right: 0, wrong: null },
      { kind: "auto", answered: 0, right: 0, wrong: null },
    ]);
  });

  it("is empty before anyone hands in", () => {
    expect(quizStats(more, []).questions[0]).toEqual({
      kind: "auto",
      answered: 0,
      right: 0,
      wrong: null,
    });
  });
});

describe("capLog (issue 99)", () => {
  it("keeps the first entries the hand-in may carry and counts the rest", () => {
    const entry = { kind: "leftTab" as const, at: "2026-12-10T09:00:00.000Z" };
    const long = Array.from({ length: 205 }, () => entry);
    const capped = capLog(long);
    expect(capped.log).toHaveLength(200);
    expect(capped.logDropped).toBe(5);
    expect(capLog([entry])).toEqual({ log: [entry], logDropped: 0 });
  });
});

describe("overTime (issue 282)", () => {
  it("lets the page's own hand-in at zero arrive a little late, and never with no limit", () => {
    expect(overTime(10, 600 + 30)).toBe(false);
    expect(overTime(10, 600 + 31)).toBe(true);
    expect(overTime(null, 99_999)).toBe(false);
  });
});

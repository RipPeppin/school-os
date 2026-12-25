import { blankParts, type QuizAnswer, type QuizQuestionForStudent } from "@school-os/contract";

/** A question's answer before the student touches it. */
export function emptyAnswer(q: QuizQuestionForStudent): QuizAnswer {
  switch (q.kind) {
    case "choice":
      return { kind: "choice", picked: [] };
    case "trueFalse":
      return { kind: "trueFalse", value: null };
    case "short":
    case "essay":
      return { kind: q.kind, text: "" };
    case "matching":
      return { kind: "matching", picked: q.lefts.map(() => null) };
    case "blank":
      return {
        kind: "blank",
        texts: blankParts(q.prompt)
          .slice(1)
          .map(() => ""),
      };
    case "number":
      return { kind: "number", value: null };
    default:
      return q satisfies never;
  }
}

/** Fully answered: a partly matched or partly filled question still counts as blank. */
export function answered(a: QuizAnswer) {
  switch (a.kind) {
    case "choice":
      return a.picked.length > 0;
    case "short":
    case "essay":
      return a.text.trim() !== "";
    case "matching":
      return a.picked.every((p) => p !== null);
    case "blank":
      return a.texts.every((text) => text.trim() !== "");
    case "trueFalse":
    case "number":
      return a.value !== null;
    default:
      return a satisfies never;
  }
}

/** Seconds as the quiz clock shows them: "4:05". */
export const mmss = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

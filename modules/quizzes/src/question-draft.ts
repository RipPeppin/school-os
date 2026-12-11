import { QuizQuestion, blankParts } from "@school-os/contract";

export const KINDS = [
  "choice",
  "trueFalse",
  "short",
  "number",
  "matching",
  "blank",
  "essay",
] as const;
export type Kind = (typeof KINDS)[number];

/** One question in the form: every kind's fields as typed text, so switching kind keeps them. */
export type Draft = {
  key: string;
  kind: Kind;
  prompt: string;
  points: string;
  options: { text: string; right: boolean }[];
  trueIsRight: boolean;
  accepted: string;
  answer: string;
  tolerance: string;
  pairs: { left: string; right: string }[];
};

/** A blank's answers sit in the prompt as [answer|other answer]; the saved prompt has ___. */
const BRACKETS = /\[([^\]]*)\]/g;
export const fromBrackets = (prompt: string) => ({
  prompt: prompt.replace(BRACKETS, "___"),
  blanks: [...prompt.matchAll(BRACKETS)].map((m) =>
    (m[1] ?? "").split("|").filter((a) => a.trim()),
  ),
});
export const toBrackets = (prompt: string, blanks: string[][]) =>
  blankParts(prompt)
    .map((part, i) => (i < blanks.length ? `${part}[${blanks[i]?.join("|")}]` : part))
    .join("");

/** A new question: multiple choice with two empty options, the first one right. */
export const emptyDraft = (): Draft => ({
  key: crypto.randomUUID(),
  kind: "choice",
  prompt: "",
  points: "1",
  options: [
    { text: "", right: true },
    { text: "", right: false },
  ],
  trueIsRight: true,
  accepted: "",
  answer: "",
  tolerance: "0",
  pairs: [
    { left: "", right: "" },
    { left: "", right: "" },
  ],
});

export function fromQuestion(q: QuizQuestion): Draft {
  // The key is the question's ID, so it survives edits and moves (issue 307).
  const d = {
    ...emptyDraft(),
    key: q.id,
    kind: q.kind,
    prompt: q.prompt,
    points: String(q.points),
  };
  if (q.kind === "choice")
    return { ...d, options: q.options.map((text, i) => ({ text, right: q.correct.includes(i) })) };
  if (q.kind === "trueFalse") return { ...d, trueIsRight: q.correct };
  if (q.kind === "short") return { ...d, accepted: q.accepted.join("\n") };
  if (q.kind === "number")
    return { ...d, answer: String(q.answer), tolerance: String(q.tolerance) };
  if (q.kind === "matching") return { ...d, pairs: q.pairs };
  if (q.kind === "blank") return { ...d, prompt: toBrackets(q.prompt, q.blanks) };
  return d;
}

/** The question the draft describes, or null while it isn't finished. */
export function toQuestion(d: Draft): QuizQuestion | null {
  const base = { id: d.key, prompt: d.prompt, points: Number(d.points) };
  const num = (s: string) => (s.trim() === "" ? Number.NaN : Number(s));
  const parsed = QuizQuestion.safeParse(
    d.kind === "choice"
      ? {
          ...base,
          kind: "choice",
          options: d.options.map((o) => o.text),
          correct: d.options.flatMap((o, i) => (o.right ? [i] : [])),
        }
      : d.kind === "trueFalse"
        ? { ...base, kind: "trueFalse", correct: d.trueIsRight }
        : d.kind === "short"
          ? { ...base, kind: "short", accepted: d.accepted.split("\n").filter((a) => a.trim()) }
          : d.kind === "number"
            ? { ...base, kind: "number", answer: num(d.answer), tolerance: num(d.tolerance) }
            : d.kind === "matching"
              ? { ...base, kind: "matching", pairs: d.pairs }
              : d.kind === "blank"
                ? { ...base, kind: "blank", ...fromBrackets(d.prompt) }
                : { ...base, kind: "essay" },
  );
  return parsed.success ? parsed.data : null;
}

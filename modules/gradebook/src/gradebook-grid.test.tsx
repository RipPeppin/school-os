// @vitest-environment happy-dom
import { LineItem, Person, Result, SectionId } from "@school-os/contract";
import { createInstance } from "i18next";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GradebookGrid } from "./gradebook-grid.tsx";

const mutate =
  vi.fn<(input: { lineItemId: string; studentId: string; score: number | null }) => void>();
const setFinal = vi.fn<(input: Record<string, unknown>) => void>();
vi.mock("./hooks.ts", () => ({
  useSetResult: () => ({ mutate, isPending: false }),
  useSetFinalGrade: () => ({ mutate: setFinal, isPending: false }),
}));

// The link needs the app's router; where it goes is what matters here.
vi.mock("@tanstack/react-router", () => ({
  Link: ({ params, children }: { params: { assignmentId: string }; children: ReactNode }) => (
    <a href={params.assignmentId}>{children}</a>
  ),
}));

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const student = (id: string) =>
  Person.parse({ id, schoolId: "s", givenName: id, familyName: "X", roles: ["student"] });
const item = LineItem.parse({
  id: "li-1",
  schoolId: "s",
  sectionId: "sec",
  categoryId: "cat",
  gradingPeriodId: "q1",
  title: "Revision",
  kind: "test",
  assignedAt: "2026-01-01T00:00:00Z",
  dueAt: "2026-01-02T00:00:00Z",
  pointsPossible: 10,
  source: "assignments",
});
const book = (score: number | null, submittedAt: string | null = null) => ({
  lineItems: [item],
  held: [] as string[],
  students: [student("a"), student("b")],
  results: [
    Result.parse({
      id: "r-a",
      schoolId: "s",
      lineItemId: item.id,
      studentId: "a",
      status: "graded",
      score,
      submittedAt,
      gradedAt: null,
    }),
  ],
  averages: { a: 80 },
  overrides: { b: 70 },
  section: { id: SectionId.parse("sec") },
  categories: [],
  rules: { latePercentPerDay: 10, missingPercent: 0 },
  dueDates: [],
});

// No translations: t() returns the key, which is all these tests need.
const i18n = createInstance();
beforeAll(() => i18n.use(initReactI18next).init({ lng: "en", resources: {} }));

let container: HTMLElement;

let root: Root;

beforeEach(() => {
  mutate.mockClear();
  setFinal.mockClear();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

const cell = (name: string) => {
  const input = container.querySelector<HTMLInputElement>(`[data-cell="${name}"]`);
  if (!input) throw new Error(`no cell ${name}`);
  return input;
};

// React only sees a typed value set through the DOM's own setter.
const setNativeValue = (input: HTMLInputElement, value: string) =>
  Reflect.set(HTMLInputElement.prototype, "value", value, input);

/** Types into the first cell the way React sees it, then presses a key there. */
async function typeAndPress(value: string, key: string) {
  const input = cell("0:0");
  await act(async () => input.focus());
  await act(async () => {
    setNativeValue(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => {
    input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
  });
}

describe("GradebookGrid", () => {
  it.each([
    { held: ["li-1"], mayPost: true, says: true, link: "li-1" },
    { held: ["li-1"], mayPost: false, says: true, link: undefined },
    { held: [], mayPost: true, says: false, link: undefined },
  ])("says which work is held, and links whoever may post it: %o", async (c) => {
    await act(async () =>
      root.render(
        <GradebookGrid
          book={{ ...book(9), held: c.held }}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost={c.mayPost}
          current={false}
        />,
      ),
    );
    const header = [...container.querySelectorAll("th")].find((th) =>
      th.textContent?.includes("Revision"),
    );
    expect(header?.textContent?.includes("classes.gradebook.held")).toBe(c.says);
    expect(header?.querySelector("a")?.getAttribute("href")).toBe(c.link);
  });

  it("locks every score and final grade of a closed quarter, and points each to the note that says why", async () => {
    await act(async () =>
      root.render(
        <GradebookGrid
          book={book(9)}
          today="2026-02-01"
          gradingPeriodId="q1"
          lockedBy="note"
          mayPost={false}
          current={false}
        />,
      ),
    );
    const inputs = [...container.querySelectorAll("input")];
    expect(inputs).toHaveLength(4);
    for (const input of inputs) {
      expect(input.readOnly).toBe(true);
      expect(input.getAttribute("aria-describedby")?.split(" ")).toContain("note");
    }
    // The arrow keys still move through it, and leaving a cell saves nothing.
    await act(async () => cell("0:0").focus());
    await act(async () => {
      cell("0:0").dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(document.activeElement).toBe(cell("1:0"));
    expect(mutate).not.toHaveBeenCalled();
    expect(setFinal).not.toHaveBeenCalled();
  });

  it("shows what a late score counts as, tied to its cell", async () => {
    await act(async () =>
      root.render(
        <GradebookGrid
          book={book(9, "2026-01-03T12:00:00Z")}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost
          current={false}
        />,
      ),
    );
    const note = document.getElementById("0:0-counts");
    expect(note?.textContent).toBe("classes.gradebook.countsAs");
    expect(cell("0:0").getAttribute("aria-describedby")).toBe("0:0-counts");
    await act(async () =>
      root.render(
        <GradebookGrid
          book={book(9)}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost
          current={false}
        />,
      ),
    );
    expect(cell("0:0").hasAttribute("aria-describedby")).toBe(false);
  });

  it.each(["Enter", "ArrowDown", "ArrowUp"])("saves once when %s moves focus", async (key) => {
    await act(async () =>
      root.render(
        <GradebookGrid
          book={book(null)}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost
          current={false}
        />,
      ),
    );
    await typeAndPress("8", key);
    // Moving focus blurs the cell, which commits again; that must not send a second save.
    await act(async () => cell("0:0").blur());
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith({ lineItemId: "li-1", studentId: "a", score: 8 });
  });

  it("moves to the next student on Enter", async () => {
    await act(async () =>
      root.render(
        <GradebookGrid
          book={book(null)}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost
          current={false}
        />,
      ),
    );
    await typeAndPress("8", "Enter");
    expect(document.activeElement).toBe(cell("1:0"));
  });

  it("rejects a score that isn't a finite number", async () => {
    await act(async () =>
      root.render(
        <GradebookGrid
          book={book(null)}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost
          current={false}
        />,
      ),
    );
    await typeAndPress("Infinity", "Enter");
    expect(mutate).not.toHaveBeenCalled();
    expect(cell("0:0").value).toBe("");
  });

  it("shows the server's score after a refetch when nothing is being typed", async () => {
    await act(async () =>
      root.render(
        <GradebookGrid
          book={book(5)}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost
          current={false}
        />,
      ),
    );
    expect(cell("0:0").value).toBe("5");
    await act(async () =>
      root.render(
        <GradebookGrid
          book={book(7)}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost
          current={false}
        />,
      ),
    );
    expect(cell("0:0").value).toBe("7");
  });

  it("sets a final grade once, with the average as the hint, and clears one back to the average", async () => {
    await act(async () =>
      root.render(
        <GradebookGrid
          book={book(8)}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost
          current={false}
        />,
      ),
    );
    const [a, b] = container.querySelectorAll<HTMLInputElement>(
      'input[aria-label^="classes.gradebook.finalGradeLabel"]',
    );
    if (!a || !b) throw new Error("no final grade inputs");
    expect(a.placeholder).toBe("80");
    expect(b.value).toBe("70");
    // The calculated average stays in its own cell, which describes the input once it has a number.
    const average = document.getElementById(a.getAttribute("aria-describedby") ?? "");
    expect(average?.textContent).toContain("80");
    for (const [input, value] of [
      [a, "93"],
      [b, ""],
    ] as const) {
      await act(async () => input.focus());
      await act(async () => {
        setNativeValue(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      });
      await act(async () => input.blur());
    }
    expect(setFinal.mock.calls).toEqual([
      [{ sectionId: "sec", studentId: "a", gradingPeriodId: "q1", percent: 93 }],
      [{ sectionId: "sec", studentId: "b", gradingPeriodId: "q1", percent: null }],
    ]);
  });
});

it("takes no score for work due after a student's last day", async () => {
  const later = { ...item, id: "li-2", title: "Later", dueAt: "2026-01-09T00:00:00Z" };
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <GradebookGrid
          book={{ ...book(8), lineItems: [item, later], lastDays: { a: "2026-01-05" } }}
          today="2026-02-01"
          gradingPeriodId="q1"
          mayPost={false}
          current={false}
        />
      </I18nextProvider>,
    ),
  );
  // Newest work first: the later piece is locked for them, the older one is not.
  const [final, late, older] = container.querySelectorAll<HTMLInputElement>(
    "tbody tr:first-child input",
  );
  expect([final, late, older].map((i) => i?.readOnly)).toEqual([false, true, false]);
});

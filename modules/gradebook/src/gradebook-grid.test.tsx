// @vitest-environment happy-dom
import { LineItem, Person, Result } from "@school-os/contract";
import { createInstance } from "i18next";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { initReactI18next } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { GradebookGrid } from "./gradebook-grid.tsx";

const mutate =
  vi.fn<(input: { lineItemId: string; studentId: string; score: number | null }) => void>();
vi.mock("./hooks.ts", () => ({ useSetResult: () => ({ mutate, isPending: false }) }));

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
const book = (score: number | null) => ({
  lineItems: [item],
  students: [student("a"), student("b")],
  results: [
    Result.parse({
      id: "r-a",
      schoolId: "s",
      lineItemId: item.id,
      studentId: "a",
      status: "graded",
      score,
      submittedAt: null,
      gradedAt: null,
    }),
  ],
  averages: {},
  categories: [],
});

// No translations: t() returns the key, which is all these tests need.
const i18n = createInstance();
beforeAll(() => i18n.use(initReactI18next).init({ lng: "en", resources: {} }));

let container: HTMLElement;

let root: Root;

beforeEach(() => {
  mutate.mockClear();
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
  it.each(["Enter", "ArrowDown", "ArrowUp"])("saves once when %s moves focus", async (key) => {
    await act(async () => root.render(<GradebookGrid book={book(null)} today="2026-02-01" />));
    await typeAndPress("8", key);
    // Moving focus blurs the cell, which commits again; that must not send a second save.
    await act(async () => cell("0:0").blur());
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(mutate).toHaveBeenCalledWith({ lineItemId: "li-1", studentId: "a", score: 8 });
  });

  it("moves to the next student on Enter", async () => {
    await act(async () => root.render(<GradebookGrid book={book(null)} today="2026-02-01" />));
    await typeAndPress("8", "Enter");
    expect(document.activeElement).toBe(cell("1:0"));
  });

  it("rejects a score that isn't a finite number", async () => {
    await act(async () => root.render(<GradebookGrid book={book(null)} today="2026-02-01" />));
    await typeAndPress("Infinity", "Enter");
    expect(mutate).not.toHaveBeenCalled();
    expect(cell("0:0").value).toBe("");
  });

  it("shows the server's score after a refetch when nothing is being typed", async () => {
    await act(async () => root.render(<GradebookGrid book={book(5)} today="2026-02-01" />));
    expect(cell("0:0").value).toBe("5");
    await act(async () => root.render(<GradebookGrid book={book(7)} today="2026-02-01" />));
    expect(cell("0:0").value).toBe("7");
  });
});

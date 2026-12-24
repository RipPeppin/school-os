// @vitest-environment happy-dom
// No i18next instance here, so t() answers with the key: the tests read which words were picked.
// The words themselves, in both languages, are read through the assignment form's screen test.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as z from "zod";
import { Form, typedNumber, useSchoolForm } from "./form.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const Schema = z.object({
  title: z.string().trim().min(1).max(5),
  count: z.number().int().min(1).max(10),
  day: z.iso.datetime({ local: true }),
  tags: z.array(z.string()).max(1),
  hidden: z.string().min(1),
});
type Typed = { title: string; count: string; day: string; tags: string[]; hidden: string };
const good: Typed = {
  title: "Maps",
  count: "2",
  day: "2026-12-24T09:00:00",
  tags: [],
  hidden: "x",
};

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function Screen(props: {
  values?: Typed;
  onSubmit?: (checked: z.infer<typeof Schema>) => unknown;
  dayProblem?: string;
}) {
  const form = useSchoolForm({
    values: props.values ?? good,
    schema: Schema,
    toInput: (typed) => ({ ...typed, count: typedNumber(typed.count) }),
    onSubmit: props.onSubmit ?? (() => {}),
    check: () => ({ day: props.dayProblem }),
  });
  return (
    <Form of={form}>
      <form.Text name="title" label="Title" help="Short" />
      <form.Control name="tags">
        {({ error }) => (
          <div>
            <input aria-label="Tag" aria-invalid={error ? true : undefined} />
            <button type="button" onClick={() => form.set("tags", ["a", "b"])}>
              two tags
            </button>
            {error}
          </div>
        )}
      </form.Control>
      <form.Number name="count" label="Count" />
      <form.DateTime name="day" label="Day" />
      <button type="submit">Save</button>
    </Form>
  );
}

const render = (props: Parameters<typeof Screen>[0]) =>
  act(async () => root.render(<Screen {...props} />));
const box = (label: string) => {
  const id = [...container.querySelectorAll("label")].find((l) => l.textContent === label)?.htmlFor;
  const found = id && document.getElementById(id);
  if (!(found instanceof HTMLInputElement)) throw new Error(`No box "${label}"`);
  return found;
};
const type = (label: string, value: string) =>
  act(async () => {
    const input = box(label);
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (name: string) =>
  act(async () =>
    [...container.querySelectorAll("button")].find((b) => b.textContent === name)?.click(),
  );
const described = (label: string) =>
  (box(label).getAttribute("aria-describedby") ?? "")
    .split(" ")
    .map((id) => document.getElementById(id)?.textContent);

it("says nothing until a save, then follows each change, and links the words to the box", async () => {
  const onSubmit = vi.fn();
  await render({ onSubmit });
  await type("Title", " ");
  expect(box("Title").getAttribute("aria-invalid")).toBeNull();
  expect(described("Title")).toEqual(["Short"]);

  await press("Save");
  expect(described("Title")).toEqual(["Short", "form.required"]);
  expect(box("Title").getAttribute("aria-invalid")).toBe("true");
  await type("Title", "Too long");
  expect(described("Title")).toEqual(["Short", "form.tooLong"]);
  await type("Title", "Ok");
  expect(box("Title").getAttribute("aria-invalid")).toBeNull();
  expect(onSubmit).not.toHaveBeenCalled();

  await press("Save");
  expect(onSubmit).toHaveBeenCalledWith(
    { ...good, title: "Ok", count: 2 },
    undefined,
    expect.any(Function),
  );
});

it.each([
  ["Count", "", "form.required"],
  ["Count", "1.5", "form.whole"],
  ["Count", "0", "form.tooSmall"],
  ["Count", "11", "form.tooBig"],
  ["Day", "", "form.required"],
])("picks words for %s “%s”", async (label, value, words) => {
  await render({});
  await type(label, value);
  await press("Save");
  expect(described(label)).toEqual([words]);
});

it("takes the screen's own rules", async () => {
  await render({ dayProblem: "That day is closed." });
  await type("Title", "");
  await press("Save");
  expect(described("Title")).toEqual(["Short", "form.required"]);
  expect(described("Day")).toEqual(["That day is closed."]);
});

it("moves to the first mistake on screen, a screen's own control included", async () => {
  await render({});
  await type("Count", "0");
  await press("two tags");
  await press("Save");
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Tag");
  await type("Title", "");
  await press("Save");
  expect(document.activeElement).toBe(box("Title"));
});

it("still shows a problem that no box claims", async () => {
  await render({ values: { ...good, hidden: "" } });
  await press("Save");
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("form.required");
});

it("ignores a second save while one runs", async () => {
  let finish = () => {};
  const onSubmit = vi.fn(() => new Promise<void>((done) => (finish = done)));
  await render({ onSubmit });
  await press("Save");
  await press("Save");
  expect(onSubmit).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  await press("Save");
  expect(onSubmit).toHaveBeenCalledTimes(2);
});

it("holds the first values: a background refresh leaves an untouched form alone", async () => {
  const onSubmit = vi.fn();
  await render({ onSubmit });
  await render({ onSubmit, values: { ...good, title: "New", count: "9" } });
  expect([box("Title").value, box("Count").value]).toEqual(["Maps", "2"]);
  await press("Save");
  expect(onSubmit).toHaveBeenCalledWith({ ...good, count: 2 }, undefined, expect.any(Function));
});

it("shows a nested problem on the box that holds it", async () => {
  function Nested() {
    const form = useSchoolForm({
      values: { day: "" },
      schema: z.object({ graded: z.object({ day: z.string().min(1) }) }),
      toInput: (typed) => ({ graded: typed }),
      onSubmit: () => {},
    });
    return (
      <Form of={form}>
        <form.Text name="day" label="Day" />
        <button type="submit">Save</button>
      </Form>
    );
  }
  await act(async () => root.render(<Nested />));
  await press("Save");
  expect(described("Day")).toEqual(["form.required"]);
});

it("goes back to untried with the values a reset gives", async () => {
  function Sent() {
    const form = useSchoolForm({
      values: { title: "Maps" },
      schema: z.object({ title: z.string().min(1) }),
      toInput: (typed) => typed,
      onSubmit: () => {
        form.reset({ title: "" });
      },
    });
    return (
      <Form of={form}>
        <form.Text name="title" label="Title" />
        <button type="submit">Save</button>
      </Form>
    );
  }
  await act(async () => root.render(<Sent />));
  await press("Save");
  expect(box("Title").value).toBe("");
  expect(box("Title").getAttribute("aria-invalid")).toBeNull();
});

// @vitest-environment happy-dom
// The "someone else changed this" module (issue 983) through its interface. No i18next instance, so
// t() answers with the key: the words are read on the real screens (stale-save.test.tsx).
// oxlint-disable-next-line no-restricted-imports -- the module reads the server's refusal, so a test makes one
import { ORPCError } from "@orpc/client";
import { act, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const refused = (version: string) =>
  new ORPCError("BAD_REQUEST", { data: { reason: "recordChanged", version } });

let container: HTMLElement;
let root: Root;
let module: ReturnType<typeof useVersionedSave<string>>;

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

type Props = {
  opened?: string;
  error?: unknown;
  saving?: boolean;
  load?: () => Promise<string | null>;
};
const send = vi.fn<(version: string | undefined) => void>();
const reopen = vi.fn<(theirs: string) => void>();

function Editor({ opened = "1", error = null, saving = false, load }: Props) {
  const versioned = useVersionedSave<string>({
    opened,
    error,
    saving,
    load: load ?? (async () => "theirs"),
    reopen,
    send,
  });
  useEffect(() => {
    module = versioned;
  });
  return <SaveProblem of={versioned} refused="refused" />;
}
const render = (props: Props = {}) => act(async () => root.render(<Editor {...props} />));
const press = (name: string) =>
  act(async () => {
    [...container.querySelectorAll("button")].find((b) => b.textContent === name)?.click();
  });
const MINE = "saveProblem.saveMine";
const THEIRS = "saveProblem.loadTheirs";

beforeEach(() => {
  send.mockClear();
  reopen.mockClear();
});

it("saves over the version the editor opened with, whatever the record has moved to", async () => {
  await render({ opened: "1" });
  await render({ opened: "2" });
  await act(async () => module.save());
  expect(send).toHaveBeenLastCalledWith("1");
  await act(async () => module.saved("3"));
  await act(async () => module.save());
  expect(send).toHaveBeenLastCalledWith("3");
  expect(module.problem).toBeUndefined();
});

it("after a refusal blocks a plain save, and saves mine over the version it named", async () => {
  await render();
  await render({ error: refused("7") });
  expect(module.blocked).toBe(true);
  await press(MINE);
  expect(send).toHaveBeenLastCalledWith("7");
  // A save that failed for another reason keeps what the person chose.
  await render({ error: new TypeError("Failed to fetch") });
  expect(module.blocked).toBe(false);
  await act(async () => module.save());
  expect(send).toHaveBeenLastCalledWith("7");
});

it("does not save while a save runs", async () => {
  await render({ saving: true });
  await act(async () => module.save());
  expect(send).not.toHaveBeenCalled();
});

it("loads theirs, blocking saves meanwhile, and says when that fails", async () => {
  let fail: (reason: unknown) => void = () => {};
  const load = () => new Promise<string>((_, reject) => (fail = reject));
  await render({ error: refused("2"), load });
  await press(THEIRS);
  expect(module.loading).toBe(true);
  await press(MINE);
  await act(async () => module.save());
  expect(send).not.toHaveBeenCalled();
  await act(async () => fail(new TypeError("Failed to fetch")));
  expect(container.textContent).toContain("saveProblem.loadFailed");
  expect(reopen).not.toHaveBeenCalled();
  await render({ error: refused("2") });
  await press(THEIRS);
  expect(reopen).toHaveBeenLastCalledWith("theirs");
});

it.each([
  ["answers null", async () => null],
  [
    "is refused as not found",
    async () => {
      throw new ORPCError("NOT_FOUND");
    },
  ],
])("says the record was deleted when the load %s", async (_, load) => {
  await render({ error: refused("2"), load });
  await press(THEIRS);
  expect(container.textContent).toContain("saveProblem.deleted");
  expect(module.blocked).toBe(true);
  expect(reopen).not.toHaveBeenCalled();
});

it("does not start a closed editor again", async () => {
  let answer: (theirs: string) => void = () => {};
  const load = () => new Promise<string>((resolve) => (answer = resolve));
  await render({ error: refused("2"), load });
  await press(THEIRS);
  await act(async () => root.render(null));
  await act(async () => answer("late"));
  expect(reopen).not.toHaveBeenCalled();
});

// @vitest-environment happy-dom
import { createInstance } from "i18next";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { initReactI18next } from "react-i18next";
import { beforeAll, expect, it, vi } from "vitest";
import { KindRow } from "./drills.tsx";

const rename = {
  isPending: false,
  isError: false,
  mutateAsync: vi.fn<(input: unknown) => Promise<void>>(async () => {}),
};
vi.mock("../hooks.ts", () => ({
  useRenameDrillKind: () => rename,
  useRemoveDrillKind: () => ({ isPending: false, mutateAsync: vi.fn<() => Promise<void>>() }),
}));

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

// No translations: t() returns the key, so a starter kind's name is its key.
const i18n = createInstance();
beforeAll(() => i18n.use(initReactI18next).init({ lng: "en", resources: {} }));

it("renames a kind only when the name changed, and keeps keyboard focus in place", async () => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<KindRow kind="lockdown" />));
  const renameButton = () => container.querySelector<HTMLButtonElement>("button[id$='-rename']");
  await act(async () => renameButton()?.click());
  const box = container.querySelector("input");
  expect(document.activeElement).toBe(box);
  // Saved unchanged: the translated name must not replace the starter kind for everyone.
  await act(async () => container.querySelector("form")?.requestSubmit());
  expect(rename.mutateAsync).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(renameButton());

  await act(async () => renameButton()?.click());
  const input = container.querySelector("input");
  if (input) input.value = "Intruder drill";
  await act(async () => container.querySelector("form")?.requestSubmit());
  expect(rename.mutateAsync).toHaveBeenCalledWith({ kind: "lockdown", to: "Intruder drill" });
  await act(async () => root.unmount());
  container.remove();
});

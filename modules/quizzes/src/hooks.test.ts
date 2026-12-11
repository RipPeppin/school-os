// The leave-tab entries a quiz page keeps on the device until the server has them (issue 308).
import { describe, expect, it } from "vitest";
import { saveDraft, setDraftOwner } from "@school-os/ui/lib/drafts";
import { readUnsent } from "./hooks.ts";

function memory(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
    key: (i) => [...items.keys()][i] ?? null,
  };
}

describe("readUnsent", () => {
  it("reads back what a page saved before a reload, and nothing it can't trust", () => {
    setDraftOwner("student-demo-10");
    const storage = memory();
    const event = { id: "a", kind: "leftTab", at: "2026-12-10T09:01:00.000Z" };
    saveDraft(storage, "log", JSON.stringify([event]));
    expect(readUnsent(storage, "log")).toEqual([event]);
    expect(readUnsent(storage, "other attempt")).toEqual([]);
    saveDraft(storage, "log", "{not json");
    expect(readUnsent(storage, "log")).toEqual([]);
    saveDraft(storage, "log", JSON.stringify([{ ...event, kind: "napping" }]));
    expect(readUnsent(storage, "log")).toEqual([]);
  });
});

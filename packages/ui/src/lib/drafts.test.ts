import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearDrafts,
  deviceStorage,
  draftKeys,
  readDraft,
  saveDraft,
  saveWithDraft,
  setDraftOwner,
  useDraft,
} from "./drafts.ts";

// One component's single state slot, kept across "renders", so useDraft runs without a DOM.
type Slot = { key: string; text: string };
const react = vi.hoisted(() => ({ slot: undefined as Slot | undefined }));
vi.mock("react", () => ({
  useState: (init: () => Slot) => {
    react.slot ??= init();
    return [react.slot, (next: Slot) => (react.slot = next)];
  },
}));

const memory = () => {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    key: (i: number) => [...map.keys()][i] ?? null,
    get length() {
      return map.size;
    },
    map,
  };
};

const broken = () => {
  const fail = () => {
    throw new DOMException("full", "QuotaExceededError");
  };
  return { getItem: fail, setItem: fail, removeItem: fail, key: fail, length: 1 };
};

function heldSave() {
  let finish = () => {};
  const promise = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { promise, finish };
}

describe("drafts", () => {
  it("lists only the current person's drafts in a requested area", () => {
    const storage = memory();
    setDraftOwner("staff-a");
    saveDraft(storage, "hub:topic:a", "Lunch");
    saveDraft(storage, "grade:a", "Excellent");
    setDraftOwner("staff-b");
    expect(draftKeys(storage, "hub:")).toEqual([]);
    saveDraft(storage, "hub:topic:b", "Reading");
    setDraftOwner("staff-a");
    expect(draftKeys(storage, "hub:")).toEqual(["hub:topic:a"]);
    setDraftOwner("");
    expect(draftKeys(storage, "hub:")).toEqual([]);
  });
  it("neither reads nor saves a draft until the owner is known", () => {
    const storage = memory();
    storage.setItem("school-os:draft::a", "someone's");
    setDraftOwner("");
    saveDraft(storage, "a", "mine");
    expect(readDraft(storage, "a")).toBe("");
    expect(storage.map.get("school-os:draft::a")).toBe("someone's");
  });

  it("keeps typed text on the device until it is sent", () => {
    const storage = memory();
    setDraftOwner("teacher-a");
    saveDraft(storage, "message:t1", "Hello");
    expect(readDraft(storage, "message:t1")).toBe("Hello");
    saveDraft(storage, "message:t1", ""); // Sent, or erased.
    expect(readDraft(storage, "message:t1")).toBe("");
    expect(storage.length).toBe(0);
  });

  it("signing out wipes every draft and nothing else", () => {
    const storage = memory();
    setDraftOwner("teacher-a");
    saveDraft(storage, "a", "one");
    saveDraft(storage, "b", "two");
    storage.setItem("school-os:theme", "dark");
    clearDrafts(storage);
    expect([...storage.map.keys()]).toEqual(["school-os:theme"]);
  });

  it("keeps each person's drafts apart on a shared device", () => {
    const storage = memory();
    setDraftOwner("teacher-a");
    saveDraft(storage, "compose:body", "About Yusuf's reading");
    setDraftOwner("teacher-b");
    expect(readDraft(storage, "compose:body")).toBe("");
    setDraftOwner("teacher-a");
    expect(readDraft(storage, "compose:body")).toBe("About Yusuf's reading");
  });

  it("never throws when storage does", () => {
    setDraftOwner("teacher-a");
    expect(readDraft(broken(), "a")).toBe("");
    expect(() => saveDraft(broken(), "a", "text")).not.toThrow();
    expect(() => saveDraft(broken(), "a", "")).not.toThrow();
    expect(() => clearDrafts(broken())).not.toThrow();
  });

  it("clears the submitted owner's draft when a held save finishes after switching people", async () => {
    const storage = memory();
    vi.stubGlobal("localStorage", storage);
    try {
      setDraftOwner("teacher-a");
      saveDraft(storage, "assignment:title", "Submitted");
      const save = heldSave();
      const receipt = saveWithDraft({ "assignment:title": "Submitted" }, () => save.promise);
      setDraftOwner("teacher-b");
      saveDraft(storage, "assignment:title", "Another teacher's draft");
      save.finish();
      await receipt;
      expect(readDraft(storage, "assignment:title")).toBe("Another teacher's draft");
      setDraftOwner("teacher-a");
      expect(readDraft(storage, "assignment:title")).toBe("");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("useDraft", () => {
  let storage = memory();
  beforeEach(() => {
    storage = memory();
    vi.stubGlobal("localStorage", storage);
    react.slot = undefined;
    setDraftOwner("student-a");
  });
  afterEach(() => vi.unstubAllGlobals());

  // A fresh mount, as after a page reload.
  const useFreshDraft = (key: string, initial?: string) => {
    react.slot = undefined;
    return useDraft(key, initial);
  };

  it("restores what was typed after a reload, under the owner's key", () => {
    const [, set] = useFreshDraft("hand-in:a1");
    set("My essay");
    expect(storage.map.get("school-os:draft:student-a:hand-in:a1")).toBe("My essay");
    expect(useFreshDraft("hand-in:a1")[0]).toBe("My essay");
  });

  it("shows another person nothing of the owner's draft", () => {
    useFreshDraft("hand-in:a1")[1]("My essay");
    setDraftOwner("student-b");
    expect(useFreshDraft("hand-in:a1")[0]).toBe("");
  });

  it("starts an edit from the saved text when there is no draft", () => {
    expect(useFreshDraft("assignment:x:title", "Saved title")[0]).toBe("Saved title");
    useFreshDraft("assignment:x:title", "Saved title")[1]("Typed title");
    expect(useFreshDraft("assignment:x:title", "Saved title")[0]).toBe("Typed title");
  });

  it("forget removes the owner's key but keeps the field's text", () => {
    const [, set] = useFreshDraft("grade:s1");
    set("Good work");
    const [text, , forget] = useDraft("grade:s1");
    forget();
    expect(text).toBe("Good work");
    expect(storage.length).toBe(0);
    expect(useFreshDraft("grade:s1")[0]).toBe("");
  });

  it("never shows one assignment's draft on another", () => {
    useFreshDraft("hand-in:a1")[1]("For a1");
    expect(useDraft("hand-in:a2")[0]).toBe("");
    useDraft("hand-in:a2")[1]("For a2");
    expect(useDraft("hand-in:a2")[0]).toBe("For a2");
    expect(useDraft("hand-in:a1")[0]).toBe("For a1");
  });

  it("keeps the whole draft if anyone types in it after the save started", async () => {
    saveDraft(storage, "announcement:title", "Title");
    saveDraft(storage, "announcement:body", "Original");
    const save = heldSave();
    const receipt = saveWithDraft(
      { "announcement:title": "Title", "announcement:body": "Original" },
      () => save.promise,
    );
    useFreshDraft("announcement:body")[1]("New text");
    useDraft("announcement:body")[1]("Original");
    save.finish();
    await expect(receipt).resolves.toMatchObject({ draftUnchanged: false });
    expect(readDraft(storage, "announcement:title")).toBe("Title");
    expect(readDraft(storage, "announcement:body")).toBe("Original");
  });

  it("keeps the draft when the save fails", async () => {
    const key = "assignment:title";
    saveDraft(storage, key, "Try again");
    await expect(
      saveWithDraft({ [key]: "Try again" }, () => Promise.reject(new Error("Offline"))),
    ).rejects.toThrow("Offline");
    expect(readDraft(storage, key)).toBe("Try again");
  });

  it("keeps a draft retyped in another tab even if its final text matches", async () => {
    const events = new EventTarget();
    vi.stubGlobal("addEventListener", events.addEventListener.bind(events));
    vi.stubGlobal("removeEventListener", events.removeEventListener.bind(events));
    const key = "assignment:title";
    saveDraft(storage, key, "Submitted");
    const save = heldSave();
    const receipt = saveWithDraft({ [key]: "Submitted" }, () => save.promise);
    // Another tab edits the stored text and then types it back before the server answers.
    events.dispatchEvent(Object.assign(new Event("storage"), { key: storage.key(0) }));
    save.finish();
    await expect(receipt).resolves.toMatchObject({ draftUnchanged: false });
    expect(readDraft(storage, key)).toBe("Submitted");
  });

  it("hands a function the saved draft, so a failed send goes back beside newer typing", () => {
    // `set` from a render before the person typed again, as a save's error callback holds it.
    const [, staleSet] = useFreshDraft("message:t1");
    useDraft("message:t1")[1]("Typed since");
    staleSet((saved) => `Failed\n${saved}`);
    expect(useFreshDraft("message:t1")[0]).toBe("Failed\nTyped since");
  });

  it("keeps typing in memory when storage throws", () => {
    vi.stubGlobal("localStorage", broken());
    const [, set, forget] = useFreshDraft("message:t1");
    expect(() => set("Hello")).not.toThrow();
    expect(useDraft("message:t1")[0]).toBe("Hello");
    expect(() => forget()).not.toThrow();
  });

  it("keeps nothing, and never throws, where even reaching storage throws (blocked site data)", () => {
    setDraftOwner("student-a");
    vi.stubGlobal("localStorage", undefined);
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get: () => {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    expect(deviceStorage()).toBeUndefined();
    expect(() => saveDraft(deviceStorage(), "quiz-log:a", "[]")).not.toThrow();
    expect(readDraft(deviceStorage(), "quiz-log:a")).toBe("");
  });
});

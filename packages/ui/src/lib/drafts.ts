// Text people are still writing stays on the device, so a refresh or a dropped connection never
// loses it (ADR 0003). Signing out wipes it.
import { useState } from "react";

const PREFIX = "school-os:draft:";
export type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

let owner = "";
/**
 * Drafts belong to the signed-in person, so on a shared device nobody opens another person's
 * half-written message. The app shell sets this before any screen reads a draft. Until it is set,
 * drafts are neither read nor saved, so a missed call can't share them.
 */
export function setDraftOwner(personId: string) {
  owner = personId;
}
const stored = (key: string, by = owner) => `${PREFIX}${by}:${key}`;

// Storage can throw on any call (a full quota, a private window, blocked site data); a draft then
// lives only in memory instead of breaking the keystroke.
function safely<T>(run: () => T): T | undefined {
  try {
    return run();
  } catch {
    return undefined;
  }
}

// `storage` is undefined where the browser blocks site data: nothing is kept then.
export const readDraft = (storage: DraftStorage | undefined, key: string) =>
  (owner && storage && safely(() => storage.getItem(stored(key)))) || "";

/** `by` names whose draft it is when an answer may arrive after View as has switched the person. */
export function saveDraft(
  storage: DraftStorage | undefined,
  key: string,
  text: string,
  by = owner,
) {
  if (!by || !storage) return;
  const name = stored(key, by);
  safely(() => (text ? storage.setItem(name, text) : storage.removeItem(name)));
}

/** Return only keys belonging to the current person, without exposing another account's text. */
export function draftKeys(storage: DraftStorage | undefined, prefix: string): string[] {
  if (!owner || !storage) return [];
  return (
    safely(() => {
      const result: string[] = [];
      const start = stored(prefix);
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (key?.startsWith(start)) result.push(key.slice(start.length - prefix.length));
      }
      return result;
    }) ?? []
  );
}

export function clearDrafts(storage: DraftStorage) {
  safely(() => {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i));
    for (const key of keys) if (key?.startsWith(PREFIX)) storage.removeItem(key);
  });
}

/** The browser's localStorage, or undefined where even reaching it throws (blocked site data). */
export const deviceStorage = (): DraftStorage | undefined => safely(() => globalThis.localStorage);

/**
 * A text field's value, saved on the device as the person types. Call `set("")` once it is sent.
 * `key` names the field, such as `message:<threadId>`. `initial` is the saved text an edit starts
 * from; `forget` drops the draft but keeps the field's text, for a form that stays filled after saving.
 * When `key` changes (another assignment or section on the same screen), the field shows that
 * key's draft, never the last one's text.
 */
export function useDraft(key: string, initial = "") {
  const load = () => readDraft(deviceStorage(), key) || initial;
  const [state, setState] = useState(() => ({ key, text: load() }));
  const text = state.key === key ? state.text : load();
  /**
   * A function gets the saved draft, not this render's text, so a failed save can put its text
   * back next to anything typed since, even after the screen has closed.
   */
  const set = (next: string | ((saved: string) => string)) => {
    const storage = deviceStorage();
    const value = typeof next === "string" ? next : next(storage ? readDraft(storage, key) : text);
    setState({ key, text: value });
    saveDraft(storage, key, value);
  };
  const forget = () => saveDraft(deviceStorage(), key, "");
  return [text, set, forget] as const;
}

/**
 * A form's draft as one value, so its parts are written and dropped together. `keep` also takes a
 * function of what is stored now, for an answer that arrives after the form has closed.
 */
export function useKept<T extends object>(key: string, schema: { parse: (stored: unknown) => T }) {
  const [text, setText] = useDraft(key);
  const read = (json: string) => {
    try {
      return schema.parse(JSON.parse(json));
    } catch {
      return undefined;
    }
  };
  const keep = (next: T | undefined | ((saved: T | undefined) => T | undefined)) =>
    setText((saved) => {
      const value = typeof next === "function" ? next(read(saved)) : next;
      return value === undefined ? "" : JSON.stringify(value);
    });
  return [read(text), keep] as const;
}

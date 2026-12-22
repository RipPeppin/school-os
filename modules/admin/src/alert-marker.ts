import { useSyncExternalStore } from "react";
import { deviceStorage, readDraft, saveDraft } from "@school-os/ui/lib/drafts";

const listeners = new Set<() => void>();
/** Kept here where storage is blocked or full, so the open page still warns. */
const unsaved = new Map<string, string>();

/**
 * When this person started an alert to families that has no definite answer yet, as an ISO time, or
 * "". It holds nothing else about the alert. It is on the device, so a reload or a second tab warns
 * before the alert is sent again; like every draft it is theirs alone and goes when they sign out.
 */
export function alertMarker(schoolId: string, personId: string) {
  const key = `alert-started:${schoolId}`;
  const id = `${personId}:${key}`;
  const saved = () => readDraft(deviceStorage(), key, personId);
  const read = () => {
    const at = unsaved.get(id) ?? saved();
    return Number.isNaN(Date.parse(at)) ? "" : at;
  };
  const write = (at: string) => {
    saveDraft(deviceStorage(), key, at, personId);
    if (at && saved() !== at) unsaved.set(id, at);
    else unsaved.delete(id);
  };
  const dismiss = () => {
    write("");
    for (const changed of listeners) changed();
  };
  return { read, write, dismiss };
}

function subscribe(changed: () => void) {
  listeners.add(changed);
  window.addEventListener("storage", changed); // Another tab.
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/** The marker's time, kept in step with this person's other tabs, and `dismiss`. */
export function useAlertMarker(schoolId: string, personId: string) {
  const { read, dismiss } = alertMarker(schoolId, personId);
  return { startedAt: useSyncExternalStore(subscribe, read), dismiss };
}

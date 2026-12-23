// Which alerts to families this person started and has no definite answer for yet, one stored entry
// per send, so a reload or a second tab warns before the alert is sent again. An entry is written
// once, when its send starts, and holds only that time. Like every draft it goes at sign-out.
import { useSyncExternalStore } from "react";
import { deviceStorage, draftKeys, saveDraft } from "@school-os/ui/lib/drafts";

const listeners = new Set<() => void>();
const prefix = (schoolId: string) => `alert-started:${schoolId}:`;

/** Notes that this person starts an alert, and returns its entry. */
export function noteAlertStarted(schoolId: string, personId: string) {
  const at = new Date().toISOString();
  // Two tabs may start in the same millisecond. No crypto.randomUUID: it needs HTTPS.
  const entry = `${prefix(schoolId)}${at}:${Math.random().toString(36).slice(2)}`;
  saveDraft(deviceStorage(), entry, at, personId);
  return entry;
}

/** Removes entries: their answer arrived, or the person has checked. */
export function forgetAlerts(personId: string, entries: readonly string[]) {
  for (const entry of entries) saveDraft(deviceStorage(), entry, "", personId);
  for (const changed of listeners) changed();
}

/** When an entry's alert was started, as an ISO time. */
export const alertStartedAt = (schoolId: string, entry: string) =>
  entry.slice(prefix(schoolId).length).slice(0, "2026-12-09T09:30:00.000Z".length);

function subscribe(changed: () => void) {
  listeners.add(changed);
  window.addEventListener("storage", changed); // Another tab.
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/** The signed-in person's entries, oldest first, kept in step with their other tabs. */
export function useUnansweredAlerts(schoolId: string): string[] {
  const entries = useSyncExternalStore(subscribe, () =>
    draftKeys(deviceStorage(), prefix(schoolId))
      .filter((entry) => !Number.isNaN(Date.parse(alertStartedAt(schoolId, entry))))
      .toSorted()
      .join("\n"),
  );
  return entries ? entries.split("\n") : [];
}

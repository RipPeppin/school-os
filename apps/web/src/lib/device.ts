// What this browser keeps for the signed-in person: unsent changes and drafts (ADR 0003).
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { clearDrafts } from "@school-os/ui/lib/drafts";
import type { OfflineQueue } from "./offline-queue.ts";

let queue: OfflineQueue | undefined;

/** Sends unsent changes now and whenever the connection comes back. */
export function startOfflineQueue(q: OfflineQueue) {
  queue = q;
  globalThis.addEventListener("online", () => void q.flush());
  // A server error (a deploy, an outage) leaves changes queued while the browser stays online.
  setInterval(() => void q.flush(), 30_000);
  void q.flush();
}

const none = () => () => {};
/** How many changes are saved only on this device. */
export const useUnsentCount = () =>
  useSyncExternalStore(
    (onChange) => (queue ? queue.subscribe(onChange) : none()),
    () => queue?.pending().length ?? 0,
    () => 0,
  );

/** Signs out and wipes the person's unsent changes, drafts and cached school data from the device. */
export async function signOut(queryClient: QueryClient) {
  queue?.clear();
  try {
    clearDrafts(localStorage);
  } catch {
    // Storage blocked: nothing was saved there.
  }
  queryClient.clear();
  await fetch("/auth/sign-out", { method: "POST" }).catch(() => undefined);
  location.assign("/");
}

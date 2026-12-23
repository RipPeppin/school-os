// What this browser keeps for the signed-in person: unsent changes and drafts (ADR 0003).
import type { QueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { PendingChanges } from "@school-os/contract/react";
import { clearDrafts } from "@school-os/ui/lib/drafts";
import type { OfflineQueue, QueuedChange, RefusedChange } from "./offline-queue.ts";
import { CALL_TIMEOUT_MS } from "./api-client.ts";

let queue: OfflineQueue | undefined;
// Someone was signed in during this page's life, so a 401 means their session ended.
let signedIn = false;

/** Sends unsent changes now, whenever the connection comes back, and keeps open tabs in step. */
export function startOfflineQueue(q: OfflineQueue) {
  queue = q;
  globalThis.addEventListener("online", () => void q.flush());
  globalThis.addEventListener("storage", (event) => q.storageChanged(event.key));
  // A server error (a deploy, an outage) leaves changes queued while the browser stays online.
  setInterval(() => void q.flush(), 30_000);
  void q.flush();
}

/** The signed-in person from the server's `me`: only their unsent changes are sent or shown. */
export function setQueueOwner(personId: string) {
  signedIn = true;
  queue?.setOwner(personId);
  void queue?.flush();
}

/**
 * After queued changes are saved, before they leave the queue: waits for the refetch, then for
 * React Query to tell screens, which it does on the next task. Without the wait a sent reply or mark
 * vanishes for a moment before the server's copy shows (issue 452).
 */
export const shownOnScreens = (refreshing: Promise<unknown>) =>
  refreshing.then(() => new Promise((resolve) => setTimeout(resolve)));

/**
 * The server said nobody is signed in (the session expired or was revoked) while someone was. Drops
 * every cached answer, so no screen keeps showing their data, and refetches: `me` then fails and the
 * app shows the sign-in screen. Their unsent changes and drafts stay for when they sign in again.
 */
export function sessionEnded(queryClient: QueryClient) {
  if (!signedIn) return; // Already on the sign-in screen, or never signed in.
  signedIn = false;
  void queryClient.resetQueries();
}

const none = () => () => {};
const subscribe = (onChange: () => void) => (queue ? queue.subscribe(onChange) : none());
const noChanges: readonly QueuedChange[] = [];
/** The signed-in person's changes saved only on this device, oldest first. */
const usePending = () =>
  useSyncExternalStore(
    subscribe,
    () => queue?.pending() ?? noChanges,
    () => noChanges,
  );
/** How many changes are saved only on this device. */
export const useUnsentCount = () => usePending().length;
/** False when an unsent change couldn't be stored, so closing the page loses it. */
export const useUnsentKept = () =>
  useSyncExternalStore(
    subscribe,
    () => queue?.kept() ?? true,
    () => true,
  );
/** Unsent changes, for screens to keep showing until the server has them (ApiProvider's `pending`). */
export const pendingChanges: PendingChanges = {
  subscribe,
  get: () => queue?.pending() ?? noChanges,
  kept: () => queue?.kept() ?? true,
  cancel: (key) => queue?.cancel(key),
  retry: () => void queue?.flush(),
  retained: (path) => queue?.retained(path),
};

const noRefusals: readonly RefusedChange[] = [];
/** Unsent changes the server refused once the connection came back, so they were never saved. */
export const useRefusedChanges = () =>
  useSyncExternalStore(
    subscribe,
    () => queue?.refused() ?? noRefusals,
    () => noRefusals,
  );
export const dismissRefused = (keys: readonly string[]) => queue?.dismissRefused(keys);
export const retryRefused = (key: string) => queue?.retryRefused(key);

/**
 * Signs out, then wipes the person's unsent changes, drafts and cached school data from the device.
 * Resolves to false, changing nothing, when the server can't be reached: the session cookie is
 * HTTP-only, so only the server can end it, and until it does anyone on this device is still them.
 */
export async function signOut(queryClient: QueryClient): Promise<boolean> {
  const res = await fetch("/auth/sign-out", {
    method: "POST",
    signal: AbortSignal.timeout(CALL_TIMEOUT_MS),
  }).catch(() => undefined);
  // 401: the session had already ended, which is what signing out wants.
  if (!res || (!res.ok && res.status !== 401)) return false;
  signedIn = false;
  queue?.clear();
  try {
    clearDrafts(localStorage);
  } catch {
    // Storage blocked: nothing was saved there.
  }
  queryClient.clear();
  location.assign("/");
  return true;
}

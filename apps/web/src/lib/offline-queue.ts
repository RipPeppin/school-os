// Changes made without a connection wait here, in browser storage, until it returns (ADR 0003). Each
// carries an idempotency key, so a resend after a lost answer never saves twice, and the person who
// made it, so on a shared device one person's changes are never sent as another's.
//
// Storage is the source of truth, read afresh on every change, so two open tabs add to one queue
// instead of overwriting each other, and only one tab at a time sends it (`lock`).
import { errorKind, ErrorKind, newRequestId } from "@school-os/contract";
import { z } from "zod";

export type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
/** localStorage, reached on each call: when it is blocked even reaching it throws, and the queue copes. */
export const browserStorage: Storage = {
  getItem: (key) => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
  removeItem: (key) => localStorage.removeItem(key),
};

const QueuedChange = z.object({
  key: z.string(),
  path: z.string(),
  input: z.unknown(),
  personId: z.string(),
});
export type QueuedChange = z.infer<typeof QueuedChange>;
const RefusedChange = z.object({ change: QueuedChange, kind: ErrorKind });
/** A queued change the server refused on resend, with why, for a message in the reader's language. */
export type RefusedChange = z.infer<typeof RefusedChange>;

export const QUEUE_KEY = "school-os:queue";
export const REFUSED_KEY = "school-os:refused";

const statusOf = (error: unknown) =>
  typeof error === "object" && error !== null && "status" in error ? error.status : undefined;

/** The server turned the change away because the session ended: keep it for when they sign in again. */
const isUnauthorized = (error: unknown) => statusOf(error) === 401;

/**
 * Keep the change and try again later, unless the server definitely refused it. fetch rejects with a
 * TypeError when the request never arrived, and a timed-out request rejects with a DOMException; 409
 * (the first send is still being saved), 408, 425, 429 and 5xx (a deploy, an outage) all pass. 401
 * is not "offline": the person must sign in again (see `isUnauthorized`). Any other 4xx, such as
 * 400 or 403, means resending can never work.
 */
function worthRetrying(error: unknown, path: string) {
  const status = statusOf(error);
  // Staff Hub handles replays inside its own transaction. A 409 here means that the
  // audience changed, so it needs human review before another send.
  if (status === 409 && path === "staffHub.send") return false;
  if (typeof status !== "number") return true;
  return status >= 500 || [408, 409, 425, 429].includes(status) || status < 400;
}

/** Runs `run` once no other tab is sending, so two tabs never send the same change at once. */
export type Lock = (run: () => Promise<void>) => Promise<void>;
const browserLock: Lock = async (run) => {
  if (typeof navigator === "undefined" || !navigator.locks) return run();
  // Waits its turn rather than skipping: the tab holding the lock may be about to give up offline.
  await navigator.locks.request("school-os:queue-flush", run);
};

/**
 * A list kept in storage under `key`. Reads parse it once per stored value, so the same array comes
 * back until it changes (useSyncExternalStore needs that). Corrupt data reads as empty, and if
 * storage is blocked or full the list lives in memory for this tab instead of throwing.
 */
function storedList<T>(storage: Storage, key: string, schema: z.ZodType<T>) {
  let memory: string | undefined; // Set once storage refuses a write.
  let lastRaw: string | null | undefined;
  let last: readonly T[] = [];
  const raw = () => {
    if (memory !== undefined) return memory;
    try {
      return storage.getItem(key);
    } catch {
      return null;
    }
  };
  const get = (): readonly T[] => {
    const current = raw();
    if (current === lastRaw) return last;
    lastRaw = current;
    let parsed: unknown = [];
    try {
      parsed = JSON.parse(current ?? "[]");
    } catch {
      // Corrupt: start empty rather than stop the app from starting.
    }
    const list = z.array(z.unknown()).catch([]).parse(parsed);
    last = list.flatMap((item) => {
      const result = schema.safeParse(item);
      return result.success ? [result.data] : [];
    });
    return last;
  };
  const set = (next: readonly T[]) => {
    const text = JSON.stringify(next);
    if (memory !== undefined) memory = text;
    else {
      try {
        if (next.length) storage.setItem(key, text);
        else storage.removeItem(key);
      } catch {
        memory = text;
      }
    }
  };
  const update = (change: (list: readonly T[]) => readonly T[]) => set(change(get()));
  return { get, update };
}

export function createOfflineQueue(options: {
  storage: Storage;
  send: (change: QueuedChange) => Promise<unknown>;
  /**
   * Once per flush that saved or refused changes, before saved ones leave the queue: refresh what
   * screens show. `forbidden`: one was refused with a 403. Also called, with no changes, when another
   * tab's flush had one refused with a 403.
   */
  onSent?: ((changes: readonly QueuedChange[], forbidden: boolean) => Promise<unknown>) | undefined;
  lock?: Lock | undefined;
}) {
  const { storage, send, onSent, lock = browserLock } = options;
  const queue = storedList(storage, QUEUE_KEY, QueuedChange);
  const refusals = storedList(storage, REFUSED_KEY, RefusedChange);
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  // Who is signed in, from the server. Until it is known nothing is queued; others' changes wait for
  // them to sign in again.
  let owner: string | undefined;
  const ownedBy = <T>(list: readonly T[], personOf: (item: T) => string) => {
    const mine = list.filter((item) => personOf(item) === owner);
    return mine.length === list.length ? list : mine;
  };
  // Memoised on the stored arrays and owner, so screens get the same array until something changes.
  const memo = <T>(read: () => readonly T[], personOf: (item: T) => string) => {
    let from: readonly T[] | undefined;
    let fromOwner: string | undefined;
    let result: readonly T[] = [];
    return () => {
      const list = read();
      if (list !== from || owner !== fromOwner) {
        from = list;
        fromOwner = owner;
        result = owner === undefined ? [] : ownedBy(list, personOf);
      }
      return result;
    };
  };
  const mine = memo(queue.get, (c) => c.personId);
  const mineRefused = memo(refusals.get, (r) => r.change.personId);
  const drop = (key: string) => {
    queue.update((list) => list.filter((c) => c.key !== key));
    notify();
  };
  const refuse = (change: QueuedChange, error: unknown) => {
    // Revocation invalidates quotes, filenames and the body too. Keep only the failure notice.
    const inaccessible =
      change.path === "staffHub.send" && (statusOf(error) === 403 || statusOf(error) === 404);
    refusals.update((list) => [
      ...list,
      { change: inaccessible ? { ...change, input: null } : change, kind: errorKind(error) },
    ]);
  };

  const sendAll = async () => {
    // Saved changes stay queued until one refresh after the whole flush, so screens never show the
    // server's value without them, and 30 queued scores mean one refresh, not 30 (issue 528).
    const saved = new Set<string>();
    const sent: QueuedChange[] = [];
    let forbidden = false;
    const next = () => mine().find((c) => !saved.has(c.key));
    try {
      // Reads the queue afresh each time, so a change added during the flush (here or in another
      // tab) is sent too.
      for (let change = next(); change; change = next()) {
        try {
          await send(change);
          saved.add(change.key);
          sent.push(change);
        } catch (error) {
          if (worthRetrying(error, change.path) || isUnauthorized(error)) return;
          // The screen said it was saved, so the refusal must not vanish silently, and screens
          // that showed it as saved refresh to the server's copy (issue 452).
          forbidden ||= errorKind(error) === "forbidden";
          // A logout, cancellation or access check may have removed the payload in flight.
          if (!mine().some((item) => item.key === change.key)) continue;
          refuse(change, error);
          drop(change.key);
          sent.push(change);
        }
      }
    } finally {
      if (sent.length) {
        await onSent?.(sent, forbidden).catch(() => undefined);
        queue.update((list) => list.filter((c) => !saved.has(c.key)));
        notify();
      }
    }
  };
  let flushing: Promise<void> | undefined;
  let again: Promise<void> | undefined;
  // A flush asked for while one runs (the connection came back as the last attempt failed) runs once
  // more after it, instead of sharing a result that may have given up. `.finally` runs after the
  // assignment, even when there is nothing to send and sendAll ends at once.
  const flush = (): Promise<void> => {
    if (flushing) {
      return (again ??= flushing.then(() => {
        again = undefined;
        return flush();
      }));
    }
    return (flushing = lock(sendAll).finally(() => {
      flushing = undefined;
    }));
  };

  return {
    /**
     * Sends a change now. If it can't be saved yet it stays queued and resolves to undefined; a
     * definite refusal from the server still rejects, and so does an ended session (the change stays
     * queued for when that person signs in again).
     */
    async call(path: string, input: unknown): Promise<unknown> {
      // Nobody known yet to keep it for: send it, and let a failure show.
      if (owner === undefined) return send({ key: newRequestId(), path, input, personId: "" });
      const change: QueuedChange = { key: newRequestId(), path, input, personId: owner };
      const waiting = mine().length > 0;
      queue.update((list) => [...list, change]);
      notify();
      // Keep order: a change made behind unsent ones waits its turn.
      if (waiting) return void flush();
      try {
        const result = await send(change);
        drop(change.key);
        return result;
      } catch (error) {
        if (isUnauthorized(error)) throw error;
        if (worthRetrying(error, path)) return undefined;
        drop(change.key);
        throw error;
      }
    },
    flush,
    // Cancel future attempts only. A request already accepted by the school cannot be recalled.
    cancel(key: string) {
      if (mine().some((c) => c.key === key)) drop(key);
    },
    /** Check one page of destinations at a time. Re-read the keys after the check in case
     * another tab sent a reply, and write each list once for the entire page. */
    retained(path: string) {
      const person = owner;
      const current = () =>
        [...mine(), ...mineRefused().map((r) => r.change)].filter(
          (c) => c.path === path && c.input !== null,
        );
      return {
        items: current(),
        clear(outcomes: ReadonlyMap<string, "sent" | "revoked">) {
          if (!outcomes.size || owner !== person) return;
          const affected = current().filter((c) => outcomes.has(c.key));
          if (!affected.length) return;
          const keys = new Set(affected.map((c) => c.key));
          const keep = (c: QueuedChange) =>
            c.personId !== person || c.path !== path || !keys.has(c.key);
          refusals.update((list) => [
            ...list.filter((r) => keep(r.change)),
            ...affected
              .filter((c) => outcomes.get(c.key) === "revoked")
              .map((c) => ({ change: { ...c, input: null }, kind: "forbidden" as const })),
          ]);
          queue.update((list) => list.filter(keep));
          notify();
        },
      };
    },
    /** Sets who is signed in; only their changes are sent or shown. Flush to send them. */
    setOwner(personId: string) {
      if (personId === owner) return;
      owner = personId;
      notify();
    },
    /** The signed-in person's unsent changes, oldest first. The same array until it changes. */
    pending: (): readonly QueuedChange[] => mine(),
    /** The signed-in person's changes the server refused on resend. The same array until it changes. */
    refused: (): readonly RefusedChange[] => mineRefused(),
    /** Dismiss only the notices the current person saw, including a group of cleared replies. */
    dismissRefused(keys: readonly string[]) {
      const selected = new Set(keys);
      refusals.update((list) =>
        list.filter((r) => r.change.personId !== owner || !selected.has(r.change.key)),
      );
      notify();
    },
    /** Queues a refused change again under a new key (the server may remember the old one's refusal). */
    retryRefused(key: string) {
      const refusal = mineRefused().find((r) => r.change.key === key);
      if (!refusal || refusal.change.input === null) return;
      refusals.update((list) => list.filter((r) => r.change.key !== key));
      queue.update((list) => [...list, { ...refusal.change, key: newRequestId() }]);
      notify();
      void flush();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Another tab changed storage: show its changes here too. `before` is the key's old text. */
    storageChanged(key: string | null, before: string | null = null) {
      if (key === null || key === QUEUE_KEY || key === REFUSED_KEY) notify();
      // This tab may show what the person just lost, and only the tab that sent the change was told.
      const lost = (r: RefusedChange) => r.kind === "forbidden" && !before?.includes(r.change.key);
      if (key === REFUSED_KEY && mineRefused().some(lost))
        void onSent?.([], true).catch(() => undefined);
    },
    /** Signing out wipes the signed-in person's unsent and refused changes from the device; others' stay. */
    clear() {
      queue.update((list) => list.filter((c) => c.personId !== owner));
      refusals.update((list) => list.filter((r) => r.change.personId !== owner));
      owner = undefined;
      notify();
    },
  };
}

export type OfflineQueue = ReturnType<typeof createOfflineQueue>;

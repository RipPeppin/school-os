// Changes made without a connection wait here, in browser storage, until it returns (ADR 0003). Each
// carries an idempotency key, so a resend after a lost answer never saves twice, and the person who
// made it, so on a shared device one person's changes are never sent as another's.

export type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
export type QueuedChange = { key: string; path: string; input: unknown; personId: string };

export const QUEUE_KEY = "school-os:queue";

/**
 * Keep the change and try again later, unless the server definitely refused it. fetch rejects with a
 * TypeError when the request never arrived; 401 (signed out while offline), 409 (the first send is
 * still being saved), 408, 425, 429 and 5xx (a deploy, an outage) all pass. Only another 4xx, such as
 * 400 or 403, means resending can never work.
 */
export function worthRetrying(error: unknown) {
  if (error instanceof TypeError) return true;
  const status =
    typeof error === "object" && error !== null && "status" in error ? error.status : undefined;
  if (typeof status !== "number") return true;
  return status >= 500 || [401, 408, 409, 425, 429].includes(status) || status < 400;
}

const isChange = (v: unknown): v is QueuedChange =>
  typeof v === "object" &&
  v !== null &&
  "key" in v &&
  typeof v.key === "string" &&
  "path" in v &&
  typeof v.path === "string" &&
  "personId" in v &&
  typeof v.personId === "string";

export function createOfflineQueue(options: {
  storage: Storage;
  send: (change: QueuedChange) => Promise<unknown>;
  /** Who is signed in now. Only their changes are sent; others wait for them to sign in again. */
  personId: () => string;
}) {
  const { storage, send, personId } = options;
  const listeners = new Set<() => void>();
  const stored: unknown = JSON.parse(storage.getItem(QUEUE_KEY) ?? "[]");
  let items = Array.isArray(stored) ? stored.filter(isChange) : [];
  const save = (next: QueuedChange[]) => {
    items = next;
    if (items.length) storage.setItem(QUEUE_KEY, JSON.stringify(items));
    else storage.removeItem(QUEUE_KEY);
    for (const listener of listeners) listener();
  };
  const drop = (key: string) => save(items.filter((i) => i.key !== key));
  const mine = () => {
    const me = personId();
    return items.filter((i) => i.personId === me);
  };

  const sendAll = async () => {
    // Reads the queue afresh each time, so a change added during the flush is sent too.
    for (let change = mine()[0]; change; change = mine()[0]) {
      try {
        await send(change);
      } catch (error) {
        if (worthRetrying(error)) return;
        // shortcut: a change the server refuses on resend is dropped; show it to the person if that happens in practice.
      }
      drop(change.key);
    }
  };
  let flushing: Promise<void> | undefined;
  // `.finally` runs after the assignment, even when there is nothing to send and sendAll ends at once.
  const flush = () =>
    (flushing ??= sendAll().finally(() => {
      flushing = undefined;
    }));

  return {
    /**
     * Sends a change now. If it can't be saved yet it stays queued and resolves to undefined; a
     * definite refusal from the server still rejects.
     */
    async call(path: string, input: unknown): Promise<unknown> {
      const change = { key: crypto.randomUUID(), path, input, personId: personId() };
      const waiting = mine().length > 0;
      save([...items, change]);
      // Keep order: a change made behind unsent ones waits its turn.
      if (waiting) return void flush();
      try {
        const result = await send(change);
        drop(change.key);
        return result;
      } catch (error) {
        if (worthRetrying(error)) return undefined;
        drop(change.key);
        throw error;
      }
    },
    flush,
    pending: (): readonly QueuedChange[] => mine(),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Signing out wipes unsent changes from the device. */
    clear: () => save([]),
  };
}

export type OfflineQueue = ReturnType<typeof createOfflineQueue>;

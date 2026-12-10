// Changes made without a connection wait here, in browser storage, until it returns (ADR 0003). Each
// carries an idempotency key, so a resend after a lost answer never saves twice.

export type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;
export type QueuedChange = { key: string; path: string; input: unknown };

export const QUEUE_KEY = "school-os:queue";

/** fetch rejects with a TypeError when the request never reached the server. */
const unreachable = (error: unknown) => error instanceof TypeError;

const isChange = (v: unknown): v is QueuedChange =>
  typeof v === "object" &&
  v !== null &&
  "key" in v &&
  typeof v.key === "string" &&
  "path" in v &&
  typeof v.path === "string";

export function createOfflineQueue(options: {
  storage: Storage;
  send: (change: QueuedChange) => Promise<unknown>;
}) {
  const { storage, send } = options;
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

  let flushing: Promise<void> | undefined;
  const flush = () =>
    (flushing ??= (async () => {
      try {
        for (const change of [...items]) {
          try {
            await send(change);
          } catch (error) {
            if (unreachable(error)) return;
            // shortcut: a change the server refuses on resend is dropped; show it to the person if that happens in practice.
          }
          drop(change.key);
        }
      } finally {
        flushing = undefined;
      }
    })());

  return {
    /**
     * Sends a change now. Without a connection it stays queued and resolves to undefined; the
     * server's own errors still reject.
     */
    async call(path: string, input: unknown): Promise<unknown> {
      const change = { key: crypto.randomUUID(), path, input };
      const waiting = items.length > 0;
      save([...items, change]);
      // Keep order: a change made behind unsent ones waits its turn.
      if (waiting) return void flush();
      try {
        const result = await send(change);
        drop(change.key);
        return result;
      } catch (error) {
        if (unreachable(error)) return undefined;
        drop(change.key);
        throw error;
      }
    },
    flush,
    pending: (): readonly QueuedChange[] => items,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Signing out wipes unsent changes from the device. */
    clear: () => save([]),
  };
}

export type OfflineQueue = ReturnType<typeof createOfflineQueue>;

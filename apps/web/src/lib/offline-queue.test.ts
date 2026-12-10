import { describe, expect, it } from "vitest";
import { createOfflineQueue, type QueuedChange, type Storage } from "./offline-queue.ts";

const memory = (): Storage => {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
};
const offline = () => Promise.reject(new TypeError("Failed to fetch"));

describe("offline queue", () => {
  it("keeps a change made offline, even across a refresh, and sends it once the connection returns", async () => {
    const storage = memory();
    const sent: QueuedChange[] = [];
    let online = false;
    const make = () =>
      createOfflineQueue({
        storage,
        send: (item) => (online ? Promise.resolve(void sent.push(item)) : offline()),
      });
    const queue = make();
    await queue.call("attendance.take", { a: 1 });
    await queue.call("attendance.take", { a: 2 });
    expect(queue.pending()).toHaveLength(2);
    const reloaded = make(); // An accidental refresh.
    expect(reloaded.pending()).toHaveLength(2);
    online = true;
    await reloaded.flush();
    expect(reloaded.pending()).toEqual([]);
    expect(sent.map((i) => i.input)).toEqual([{ a: 1 }, { a: 2 }]);
  });

  it("resends with the same idempotency key, so the server saves it once", async () => {
    const keys: string[] = [];
    let fail = true;
    const queue = createOfflineQueue({
      storage: memory(),
      send: (item) => {
        keys.push(item.key);
        return fail ? offline() : Promise.resolve("saved");
      },
    });
    await queue.call("core.setLanguage", { language: "ar" });
    fail = false;
    await queue.flush();
    await queue.flush();
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBe(keys[1]);
  });

  it("answers at once when online and passes on errors the server sent", async () => {
    const queue = createOfflineQueue({
      storage: memory(),
      send: (item) =>
        item.input === "bad" ? Promise.reject(new Error("FORBIDDEN")) : Promise.resolve("ok"),
    });
    expect(await queue.call("p", "good")).toBe("ok");
    await expect(queue.call("p", "bad")).rejects.toThrow("FORBIDDEN");
    expect(queue.pending()).toEqual([]);
  });

  it("tells listeners when unsent changes come and go, and clear wipes them", async () => {
    const queue = createOfflineQueue({ storage: memory(), send: offline });
    const seen: number[] = [];
    queue.subscribe(() => seen.push(queue.pending().length));
    await queue.call("p", 1);
    queue.clear();
    expect(seen).toEqual([1, 0]);
  });
});

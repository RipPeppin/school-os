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
/** An error the server answered with, as the oRPC client throws it. */
const answered = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });
const me = () => "teacher-1";

describe("offline queue", () => {
  it("keeps a change made offline, even across a refresh, and sends it once the connection returns", async () => {
    const storage = memory();
    const sent: QueuedChange[] = [];
    let online = false;
    const make = () =>
      createOfflineQueue({
        storage,
        personId: me,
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
      personId: me,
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
      personId: me,
      send: (item) =>
        item.input === "bad" ? Promise.reject(answered(403)) : Promise.resolve("ok"),
    });
    expect(await queue.call("p", "good")).toBe("ok");
    await expect(queue.call("p", "bad")).rejects.toThrow("HTTP 403");
    expect(queue.pending()).toEqual([]);
  });

  it("tells listeners when unsent changes come and go, and clear wipes them", async () => {
    const queue = createOfflineQueue({ storage: memory(), send: offline, personId: me });
    const seen: number[] = [];
    queue.subscribe(() => seen.push(queue.pending().length));
    await queue.call("p", 1);
    queue.clear();
    expect(seen).toEqual([1, 0]);
  });

  it.each([401, 409, 429, 502, 503])(
    "keeps a change when the server answers %i, and sends it later",
    async (status) => {
      let failing = true;
      const sent: unknown[] = [];
      const queue = createOfflineQueue({
        storage: memory(),
        personId: me,
        send: (item) =>
          failing ? Promise.reject(answered(status)) : Promise.resolve(void sent.push(item.input)),
      });
      expect(await queue.call("attendance.take", "register")).toBeUndefined();
      expect(queue.pending()).toHaveLength(1);
      failing = false;
      await queue.flush();
      expect(sent).toEqual(["register"]);
      expect(queue.pending()).toEqual([]);
    },
  );

  it("also sends a change made while a flush is running", async () => {
    const sent: unknown[] = [];
    let online = false;
    const queue = createOfflineQueue({
      storage: memory(),
      personId: me,
      send: async (item) => {
        if (!online) throw new TypeError("Failed to fetch");
        sent.push(item.input);
      },
    });
    await queue.call("p", 1);
    online = true;
    const flushing = queue.flush();
    await queue.call("p", 2); // Queued behind 1 while the flush runs.
    await flushing;
    expect(sent).toEqual([1, 2]);
    expect(queue.pending()).toEqual([]);
  });

  it("never sends one person's changes as another's on a shared device", async () => {
    const storage = memory();
    let who = "teacher-a";
    const sent: string[] = [];
    let online = false;
    const queue = createOfflineQueue({
      storage,
      personId: () => who,
      send: async (item) => {
        if (!online) throw new TypeError("Failed to fetch");
        sent.push(`${item.personId}:${String(item.input)}`);
      },
    });
    await queue.call("p", "a's register");
    who = "teacher-b";
    online = true;
    await queue.flush();
    expect(sent).toEqual([]);
    expect(queue.pending()).toEqual([]);
    who = "teacher-a";
    await queue.flush();
    expect(sent).toEqual(["teacher-a:a's register"]);
  });
});

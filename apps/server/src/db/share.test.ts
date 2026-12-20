import { expect, it } from "vitest";
import { batched, byId, MAX_BATCH, shared } from "./share.ts";

/** A table whose rows the test changes, and a log of what each read asked for. */
function table() {
  const rows = new Map([["a", "1"]]);
  const reads: string[][] = [];
  const get = batched(async (_db: object, ids: string[]) => {
    reads.push([...ids]);
    const seen = byId(
      ids.flatMap((id) => (rows.has(id) ? [{ id, value: rows.get(id) }] : [])),
      (r) => r.id,
    );
    await new Promise((resolve) => setTimeout(resolve, 5));
    return (id: string) => seen(id).map((r) => r.value);
  });
  return { rows, reads, get };
}

it("answers callers of one moment with one read, each with only its own rows", async () => {
  const db = {};
  const { reads, get } = table();
  expect(await Promise.all([get(db, "a"), get(db, "b"), get(db, "a")])).toEqual([["1"], [], ["1"]]);
  expect(reads).toEqual([["a", "b"]]);
});

it("never answers a caller with a read that started before it asked", async () => {
  const db = {};
  const { rows, reads, get } = table();
  const before = get(db, "a");
  // Once the first read is running, the row changes and someone asks again.
  while (reads.length === 0) await new Promise((resolve) => setImmediate(resolve));
  rows.set("a", "2");
  expect(await Promise.all([before, get(db, "a")])).toEqual([["1"], ["2"]]);
  expect(reads).toHaveLength(2);
});

it("shares nothing between databases, or between different arguments", async () => {
  let reads = 0;
  const read = shared(
    async (db: { name: string }, grade: number) => `${db.name}${grade}:${++reads}`,
  );
  const one = { name: "one" };
  const answers = await Promise.all([
    read(one, 7),
    read(one, 7),
    read(one, 8),
    read({ name: "two" }, 7),
  ]);
  expect(answers[0]).toBe(answers[1]);
  expect(reads).toBe(3);
  expect(answers.map((a) => a.split(":")[0])).toEqual(["one7", "one7", "one8", "two7"]);
});

it("gives a failure to everyone waiting on it, and reads again next time", async () => {
  let fail = true;
  const read = shared(async (_db: object) => {
    if (fail) throw new Error("down");
    return [1];
  });
  const db = {};
  const both = await Promise.allSettled([read(db), read(db)]);
  expect(both.map((r) => r.status)).toEqual(["rejected", "rejected"]);
  fail = false;
  const rows = await read(db);
  expect(rows).toEqual([1]);
  // Callers share the array, so changing it in place fails.
  expect(() => rows.push(2)).toThrow(TypeError);
});

it("fails only the caller whose ID the database refuses", async () => {
  const reads: number[] = [];
  const get = batched(async (_db: object, ids: string[]) => {
    reads.push(ids.length);
    if (ids.includes("bad")) throw new Error("Failed query", { cause: { code: "22021" } });
    return (id: string) => id.toUpperCase();
  });
  const db = {};
  const got = await Promise.allSettled([get(db, "a"), get(db, "bad"), get(db, "b")]);
  expect(got.map((r) => (r.status === "fulfilled" ? r.value : r.status))).toEqual([
    "A",
    "rejected",
    "B",
  ]);
  expect(reads).toEqual([3, 1, 1, 1]);
});

it("doesn't ask again one by one when the database is down", async () => {
  let reads = 0;
  const get = batched(async (_db: object, _ids: string[]) => {
    reads++;
    throw new Error("timeout");
  });
  const db = {};
  const got = await Promise.allSettled([get(db, "a"), get(db, "b")]);
  expect(got.map((r) => r.status)).toEqual(["rejected", "rejected"]);
  expect(reads).toBe(1);
});

it("splits a long queue into queries of a bounded size", async () => {
  const sizes: number[] = [];
  const get = batched(async (_db: object, ids: number[]) => {
    sizes.push(ids.length);
    return (id: number) => id;
  });
  const db = {};
  const ids = Array.from({ length: MAX_BATCH + 2 }, (_, i) => i);
  expect(await Promise.all(ids.map((id) => get(db, id)))).toEqual(ids);
  expect(sizes).toEqual([MAX_BATCH, 2]);
});

it("freezes shared answers all the way down", async () => {
  const sections = shared(async (_db: object) => [{ studentIds: ["a"] }]);
  const rows = batched(async (_db: object, ids: string[]) =>
    byId(
      ids.map((id) => ({ id, tags: ["x"] })),
      (r) => r.id,
    ),
  );
  const db = {};
  const [section] = await sections(db);
  const [row] = await rows(db, "a");
  expect(() => section?.studentIds.push("b")).toThrow(TypeError);
  expect(() => row?.tags.push("y")).toThrow(TypeError);
});

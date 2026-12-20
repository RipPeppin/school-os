import { expect, it } from "vitest";
import { batched, byId, shared } from "./share.ts";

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

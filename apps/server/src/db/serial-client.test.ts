// Needs PostgreSQL. A transaction's queries take turns, whatever code starts them (issue 707).
import { Client, Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";
import { SerialClient } from "./serial-client.ts";
import { describePostgres, watchOverlaps } from "../testing.ts";

const url = process.env["CONTROL_DATABASE_URL"];

describePostgres("SerialClient", () => {
  const watch = watchOverlaps(Client.prototype);
  const pools: Pool[] = [];
  const pool = (extra: object) =>
    pools[pools.push(new Pool({ connectionString: url, ...extra })) - 1]!;
  beforeAll(() => void watch.count());
  afterAll(async () => {
    watch.restore();
    await Promise.all(pools.map((p) => p.end()));
  });

  const overlapsOf = async (p: Pool) => {
    const before = watch.count();
    const client = await p.connect();
    try {
      await client.query("begin");
      const rows = await Promise.all(
        [1, 2, 3].map((n) => client.query("select pg_sleep(0.02), $1::int as n", [n])),
      );
      await client.query("commit");
      expect(rows.map((r) => r.rows[0].n)).toEqual([1, 2, 3]);
    } finally {
      client.release();
    }
    return watch.count() - before;
  };

  it("finds overlaps on a plain pool, so the count below means something", async () => {
    expect(await overlapsOf(pool({}))).toBeGreaterThan(0);
  });

  it("never sends a query while the connection is busy, and keeps their order", async () => {
    expect(await overlapsOf(pool({ Client: SerialClient }))).toBe(0);
  });

  it("lets one failing query fail alone, and the connection works after the rollback", async () => {
    const p = pool({ Client: SerialClient });
    const before = watch.count();
    const client = await p.connect();
    try {
      await client.query("begin");
      const outcomes = await Promise.allSettled([
        client.query("select 1 as n"),
        client.query("select 1/0"),
        client.query("select 3 as n"),
      ]);
      expect(outcomes.map((o) => o.status)).toEqual(["fulfilled", "rejected", "rejected"]);
      expect(outcomes[1]).toMatchObject({ reason: { code: "22012" } });
      // Once PostgreSQL refuses a statement, the transaction is aborted, as without SerialClient.
      expect(outcomes[2]).toMatchObject({ reason: { code: "25P02" } });
      await client.query("rollback");
      expect((await client.query("select 4 as n")).rows[0].n).toBe(4);
    } finally {
      client.release();
    }
    expect(watch.count() - before).toBe(0);
  });

  it("passes callback and pool.query calls straight through", async () => {
    const p = pool({ Client: SerialClient });
    expect((await p.query("select 5 as n")).rows[0].n).toBe(5);
    const client = await p.connect();
    try {
      const rows = await new Promise<number>((resolve, reject) =>
        client.query("select 6 as n", (error, result) =>
          error ? reject(error) : resolve(result.rows[0].n),
        ),
      );
      expect(rows).toBe(6);
    } finally {
      client.release();
    }
  });
});

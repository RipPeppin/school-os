// No PostgreSQL needed: pools connect only on their first query.
import { afterAll, describe, expect, it } from "vitest";
import { closeAll, MAX_SCHOOL_POOLS, openSchoolPools, POOL_LIMITS, schoolDb } from "./index.ts";

describe("school database pools", () => {
  afterAll(() => closeAll());

  it("keeps at most MAX_SCHOOL_POOLS open, dropping the least recently used", () => {
    const url = (n: number) => `postgres://localhost:5432/school_${n}`;
    const first = schoolDb(url(0));
    const second = schoolDb(url(1));
    for (let n = 2; n < MAX_SCHOOL_POOLS; n++) schoolDb(url(n));
    expect(schoolDb(url(0))).toBe(first); // used again, so now the most recent

    schoolDb(url(MAX_SCHOOL_POOLS));
    expect(openSchoolPools()).toBe(MAX_SCHOOL_POOLS);
    expect(schoolDb(url(0))).toBe(first);
    const reopened = schoolDb(url(1));
    expect(reopened).not.toBe(second);
    expect(second.$client.options.max).toBe(POOL_LIMITS.max);
  });

  it("closes every pool, evicted ones included", async () => {
    const evicted = schoolDb("postgres://localhost:5432/evicted");
    for (let n = 0; n < MAX_SCHOOL_POOLS; n++) schoolDb(`postgres://localhost:5432/other_${n}`);
    expect(evicted.$client.ended).toBe(false);
    await closeAll();
    expect(evicted.$client.ended).toBe(true);
    expect(openSchoolPools()).toBe(0);
  });
});

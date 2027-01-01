// No PostgreSQL needed: pools connect only on their first query.
import { afterAll, describe, expect, it, onTestFinished, vi } from "vitest";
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

  it.each([
    ["7", 8],
    ["8", 8],
    ["12", 5],
  ])("shares 72 connections among %s schools, listeners included", async (schools, max) => {
    vi.resetModules();
    vi.stubEnv("MAX_SCHOOL_POOLS", schools);
    onTestFinished(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });
    const { POOL_LIMITS: limits } = await import("./index.ts");
    expect(limits.max).toBe(max);
    expect(Number(schools) * (limits.max + 1)).toBeLessThanOrEqual(72);
  });

  it("keeps an evicted pool open for the five minutes an emergency alert may take", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const evicted = schoolDb("postgres://localhost:5432/sending");
    for (let n = 0; n < MAX_SCHOOL_POOLS; n++) schoolDb(`postgres://localhost:5432/busy_${n}`);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(evicted.$client.ending).toBe(false);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(evicted.$client.ending).toBe(true);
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

import { describe, expect, it } from "vitest";
import { createPageHistory } from "./optimistic.ts";

describe("Staff Hub optimistic page history", () => {
  it("keeps the path to a pending change but releases it once all work settles", () => {
    const history = createPageHistory();
    let page = {};
    const original = history.record({}, page);
    for (let index = 0; index < 1_000; index++) {
      const next = {};
      history.settle(history.record(page, next));
      page = next;
    }
    expect(history.distance(page, original)).toBe(1_000);
    history.settle(original);
    expect(history.distance(page, original)).toBeUndefined();
    const next = {};
    const newChange = history.record(page, next);
    expect(history.distance(next, original)).toBeUndefined();
    history.settle(newChange);
  });

  it("distinguishes changes on a rolled-back branch from new changes on the restored page", () => {
    const history = createPageHistory();
    const first = {};
    const discarded = {};
    const replacement = {};
    const base = history.record({}, first);
    const abandoned = history.record(first, discarded);
    const fresh = history.record(first, replacement);
    expect(history.distance(replacement, abandoned)).toBeUndefined();
    expect(history.distance(replacement, base)).toBe(1);
    expect(history.distance({}, fresh)).toBeUndefined();
    history.settle(base);
    history.settle(abandoned);
    history.settle(fresh);
  });
});

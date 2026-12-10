// Each module's procedures and records live in modules/<name>.ts; index.ts only joins them (ADR 0009, issue 176).
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { contract } from "./index.ts";

const here = import.meta.dirname;

describe("contract layout", () => {
  it("has one file in modules/ for each group of procedures, and no other", () => {
    const files = readdirSync(`${here}/modules`).map((f) => f.replace(/\.ts$/, ""));
    expect(files.sort()).toEqual(Object.keys(contract).sort());
  });

  it("defines no procedures or records in the barrel", () => {
    const barrel = readFileSync(`${here}/index.ts`, "utf8");
    expect(barrel).not.toMatch(/\.route\(|\bz\.|\boc\./);
  });
});

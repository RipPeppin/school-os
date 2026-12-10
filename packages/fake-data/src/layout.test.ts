// Each module's handlers live in handlers/<name>.ts and its seed records in data/<name>.ts;
// index.ts and handlers/helpers.ts only join and share (ADR 0009, #176).
import { readdirSync, readFileSync } from "node:fs";
import { contract } from "@school-os/contract";
import { describe, expect, it } from "vitest";

const here = import.meta.dirname;

describe("fake data layout", () => {
  it("has one handler file for each group of procedures, besides the shared helpers", () => {
    const files = readdirSync(`${here}/handlers`)
      .map((f) => f.replace(/\.ts$/, ""))
      .filter((f) => f !== "helpers");
    expect(files.sort()).toEqual(Object.keys(contract).sort());
  });

  it("answers no procedure in the shared files", () => {
    for (const file of ["index.ts", "handlers/helpers.ts", "generate.ts"])
      expect(readFileSync(`${here}/${file}`, "utf8"), file).not.toMatch(/\.handler\(/);
  });
});

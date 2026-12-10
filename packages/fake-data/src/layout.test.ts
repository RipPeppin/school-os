// Each module's handlers live in handlers/<name>.ts and its seed records in data/<name>.ts;
// index.ts and handlers/helpers.ts only join and share (ADR 0009, issue 176).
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

  it.each(["index.ts", "handlers/helpers.ts", "generate.ts"])(
    "answers no procedure in the shared file %s",
    (file) => {
      expect(readFileSync(`${here}/${file}`, "utf8")).not.toMatch(/\.handler\(/);
    },
  );
});

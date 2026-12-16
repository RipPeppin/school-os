import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

const check = (source: string) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "raw-colors-"));
  fs.writeFileSync(path.join(dir, "file.ts"), source);
  const r = spawnSync("node", [`${import.meta.dirname}/check-raw-colors.mjs`, dir], {
    encoding: "utf8",
  });
  fs.rmSync(dir, { recursive: true });
  return r.status === 0;
};

describe("check-raw-colors", () => {
  it.each(["// #425 adds this", "const a = 1; // see #425 and #abc"])(
    "ignores issue numbers in line comments: %s",
    (line) => expect(check(line)).toBe(true),
  );

  it.each([
    'const c = "#425";',
    'const c = "#fff"; // #425',
    'const u = "https://x.test", c = "#fff";',
  ])("still flags hex colours in code: %s", (line) => expect(check(line)).toBe(false));
});

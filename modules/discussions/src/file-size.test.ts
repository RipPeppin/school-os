import { describe, expect, it } from "vitest";
import { fileSize } from "./file-size.ts";

describe("file size", () => {
  it("shows small files in whole kilobytes", () => {
    expect(fileSize(12 * 1024 + 300, "en")).toBe("12 kB");
  });

  it("shows large files in megabytes to one decimal", () => {
    expect(fileSize(1.45 * 1024 * 1024, "en")).toBe("1.5 MB");
  });

  it("keeps Western digits in Arabic", () => {
    expect(fileSize(2048, "ar")).toMatch(/2/);
  });
});

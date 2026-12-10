import { describe, expect, it } from "vitest";
import { csvCell, toCsv } from "./csv.ts";

describe("CSV for spreadsheets", () => {
  it("quotes cells and doubles their quotes", () => {
    expect(toCsv([["a", 'say "hi"', 3]])).toBe('"a","say ""hi""","3"');
  });

  it("keeps text that a spreadsheet would run as a formula from running", () => {
    for (const bad of ["=1+1", "+1", "-1+cmd", "@SUM(A1)", "\tx", "\rx"])
      expect(csvCell(bad)).toBe(`"'${bad}"`);
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
  });

  it("leaves numbers, including negative ones, as numbers", () => {
    expect(csvCell(-2)).toBe('"-2"');
    expect(csvCell(87.5)).toBe('"87.5"');
  });
});

// Palette search's name matching (issue 476), apart from search.test.ts: that suite sets up its
// own databases, so it may load server modules only after choosing them (test-databases.test.ts).
import { describe, expect, it } from "vitest";
import { searchKey } from "./search.ts";

describe("searchKey", () => {
  it("ignores case, accents, harakat and tatweel, and treats alef forms and ة/ه alike", () => {
    expect(searchKey("  José  ÉMILE ")).toBe("jose emile");
    expect(searchKey("مُحَمَّد")).toBe(searchKey("محمد"));
    expect(searchKey("مـحـمد")).toBe(searchKey("محمد"));
    for (const alef of ["أحمد", "إحمد", "آحمد", "ٱحمد"]) expect(searchKey(alef)).toBe("احمد");
    expect(searchKey("فاطمة")).toBe(searchKey("فاطمه"));
  });
});

// Palette search's name matching (issue 476), apart from search.test.ts: that suite sets up its
// own databases, so it may load server modules only after choosing them (test-databases.test.ts).
import { describe, expect, it } from "vitest";
import { searchKey } from "./search.ts";
import { excerpt, parseSearch } from "./search-query.ts";

it("keeps the phrase in a snippet after vowel marks or a page of whitespace", () => {
  expect(excerpt("مُحَمَّد ".repeat(80) + "بَابُ الْمَدْرَسَة", "باب المدرسة")).toContain("بَابُ الْمَدْرَسَة");
  expect(
    excerpt("term".repeat(54) + "\r\n".repeat(180) + "Board report", "board report"),
  ).toContain("Board report");
});
it("ignores question punctuation outside quoted phrases and accepts the definite article", () => {
  expect(parseSearch("lunch menu?", true)?.text).toBe("lunch menu");
  expect(parseSearch("وقت الباص؟", true)?.text).toBe("وقت الباص");
  expect(parseSearch('"lunch menu?"', true)?.text).toBe("lunch menu?");
  expect(parseSearch("What did we decide about the lunch policy?", true)).toMatchObject({
    intent: "decision",
    text: "lunch policy",
  });
});

describe("searchKey", () => {
  it("ignores case, accents, harakat and tatweel, and treats alef forms and ة/ه alike", () => {
    expect(searchKey("  José  ÉMILE ")).toBe("jose emile");
    expect(searchKey("مُحَمَّد")).toBe(searchKey("محمد"));
    expect(searchKey("مـحـمد")).toBe(searchKey("محمد"));
    for (const alef of ["أحمد", "إحمد", "آحمد", "ٱحمد"]) expect(searchKey(alef)).toBe("احمد");
    expect(searchKey("فاطمة")).toBe(searchKey("فاطمه"));
  });
});

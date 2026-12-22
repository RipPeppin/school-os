import { describe, expect, it } from "vitest";

import { schoolLanguage } from "./languages.ts";
import { School } from "./schemas.ts";

const both: Pick<School, "languages" | "defaultLanguage"> = {
  languages: ["en", "ar"],
  defaultLanguage: "en",
};
const englishOnly: Pick<School, "languages" | "defaultLanguage"> = {
  languages: ["en"],
  defaultLanguage: "en",
};

describe("schoolLanguage", () => {
  it("uses the first choice the school offers", () => {
    expect(schoolLanguage(both, "ar", "en")).toBe("ar");
    expect(schoolLanguage(both, undefined, "ar")).toBe("ar");
  });

  it("falls back to the school default when no choice is offered", () => {
    expect(schoolLanguage(englishOnly, "ar")).toBe("en");
    expect(schoolLanguage({ languages: ["ar"], defaultLanguage: "ar" }, "en", "fr")).toBe("ar");
    expect(schoolLanguage(both)).toBe("en");
  });

  it("skips a choice the school doesn't offer and takes the next", () => {
    expect(schoolLanguage(englishOnly, "ar", "en")).toBe("en");
  });
});

describe("School", () => {
  it("rejects a default language the school doesn't offer", () => {
    const base = {
      id: "s",
      name: "S",
      shortName: "S",
      accentHue: 0,
      timeZone: "UTC",
      scoreScale: [],
      gradingPeriods: [],
      staffAlerts: true,
    };
    expect(School.safeParse({ ...base, languages: ["en"], defaultLanguage: "ar" }).success).toBe(
      false,
    );
    expect(School.safeParse({ ...base, languages: [], defaultLanguage: "en" }).success).toBe(false);
    expect(School.safeParse({ ...base, languages: ["en"], defaultLanguage: "en" }).success).toBe(
      true,
    );
  });
});

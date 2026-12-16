import { describe, expect, it } from "vitest";
import type { GroupKind } from "@school-os/contract";
import { kindsToSave } from "./groups.tsx";

const before: GroupKind[] = [
  { id: "support", name: "Support", private: true },
  { id: "activity", name: "Activity", private: false },
];
const starter = (k: GroupKind) => before.some((b) => b.id === k.id && b.name === k.name);
const arabic = (k: GroupKind) =>
  (starter(k) && { support: "دعم", activity: "نشاط" }[k.id]) || k.name;
const english = (k: GroupKind) => k.name;
const everywhere = [english, arabic];

describe("kindsToSave", () => {
  it("keeps a starting kind's stored name when saved unchanged in another language", () => {
    const rows = before.map((k) => ({ ...k, name: arabic(k) }));
    rows[1] = { id: "activity", name: " فريق ", private: true };
    rows.push({ id: "kind-new", name: " Hifdh ", private: true });
    expect(kindsToSave(rows, before, arabic, everywhere)).toEqual({
      kind: "ok",
      kinds: [
        { id: "support", name: "Support", private: true },
        { id: "activity", name: "فريق", private: true },
        { id: "kind-new", name: "Hifdh", private: true },
      ],
    });
  });

  it("refuses a name that matches another kind as stored or as shown", () => {
    const shownInArabic = before.map((k) => ({ ...k, name: arabic(k) }));
    const add = (name: string) => [...shownInArabic, { id: "kind-new", name, private: true }];
    // Beside Support, a new "دعم" reads as a second "دعم" in Arabic; a new "support" as a second Support in English.
    expect(kindsToSave(add("دعم"), before, arabic, everywhere).kind).toBe("sameName");
    expect(kindsToSave(add(" Support "), before, arabic, everywhere).kind).toBe("sameName");
    expect(kindsToSave(add("  "), before, arabic, everywhere).kind).toBe("noName");
    // Saved by someone reading in English, "دعم" still clashes with Support as Arabic readers see it.
    const shownInEnglish = [...before, { id: "kind-new", name: "دعم", private: true }];
    expect(kindsToSave(shownInEnglish, before, english, everywhere).kind).toBe("sameName");
  });
});

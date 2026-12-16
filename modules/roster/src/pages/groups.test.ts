import { describe, expect, it } from "vitest";
import type { GroupKind } from "@school-os/contract";
import { kindsToSave } from "./groups.tsx";

const before: GroupKind[] = [
  { id: "support", name: "Support", private: true },
  { id: "activity", name: "Activity", private: false },
];
const arabic = (k: GroupKind) => ({ support: "دعم", activity: "نشاط" })[k.id] ?? k.name;

describe("kindsToSave", () => {
  it("keeps a starting kind's stored name when saved unchanged in another language", () => {
    const rows = before.map((k) => ({ ...k, name: arabic(k) }));
    rows[1] = { id: "activity", name: " فريق ", private: true };
    rows.push({ id: "kind-new", name: " Hifdh ", private: true });
    expect(kindsToSave(rows, before, arabic)).toEqual([
      { id: "support", name: "Support", private: true },
      { id: "activity", name: "فريق", private: true },
      { id: "kind-new", name: "Hifdh", private: true },
    ]);
  });
});

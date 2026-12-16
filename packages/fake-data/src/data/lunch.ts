// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import type { PersonId } from "@school-os/contract";
import { addDays, DEMO, SCHOOL_ID } from "./base.ts";

/** Next week's lunch menu, open until Friday noon, with two orders already in (issue 487). */
export function buildLunch() {
  const startsOn = "2026-12-14";
  const meals = [
    ["Chicken wrap", "Green Olive Kitchen", 650],
    ["Veggie pasta", "Green Olive Kitchen", 600],
  ] as const;
  const options = [0, 1, 2, 3, 4].flatMap((day) =>
    meals.map(([name, caterer, priceCents], i) => ({
      id: `lunch-${day + 1}-${i + 1}`,
      schoolId: SCHOOL_ID,
      startsOn,
      date: addDays(startsOn, day),
      name,
      caterer,
      priceCents,
    })),
  );
  const order = (personId: PersonId, orderedBy: PersonId, optionId: string) => ({
    personId,
    orderedBy,
    optionId,
    schoolId: SCHOOL_ID,
    date: startsOn,
  });
  return {
    weeks: [{ startsOn, schoolId: SCHOOL_ID, deadline: "2026-12-11T12:00:00" }],
    options,
    orders: [
      order(DEMO.studentK5, DEMO.parent, "lunch-1-1"),
      order(DEMO.teacher, DEMO.teacher, "lunch-1-2"),
    ],
  };
}

export type LunchRecords = ReturnType<typeof buildLunch>;

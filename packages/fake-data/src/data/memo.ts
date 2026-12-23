// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import type { MemoAudience, MemoStatus, PersonId } from "@school-os/contract";
import { DEMO, SCHOOL_ID, TODAY, addDays } from "./base.ts";

export type MemoRecord = {
  id: string;
  schoolId: string;
  /** The Monday of the memo's week. */
  weekOf: string;
  authorId: PersonId;
  heading: string;
  body: string;
  audience: MemoAudience;
  when?: { kind: "day"; day: string };
  status: MemoStatus;
  note?: string;
  createdAt: string;
};

const families = { scope: "school", to: "both" } as const;

/** Last week's memo went out; this week's has an item ready, two to check and one sent back. */
export function buildMemo(): MemoRecord[] {
  // TODAY is a Wednesday.
  const monday = addDays(TODAY, -2);
  const item = (
    id: string,
    weeksAgo: number,
    authorId: PersonId,
    heading: string,
    body: string,
    rest: Pick<MemoRecord, "status"> & Partial<Pick<MemoRecord, "audience" | "when" | "note">>,
  ): MemoRecord => ({
    id: `memo-${id}`,
    schoolId: SCHOOL_ID,
    weekOf: addDays(monday, -7 * weeksAgo),
    authorId,
    heading,
    body,
    audience: families,
    createdAt: `${addDays(monday, -7 * weeksAgo)}T09:00:00`,
    ...rest,
  });
  return [
    item(
      "picture-day",
      1,
      DEMO.office,
      "Picture day",
      "Order forms went home in folders. Return them to the office.",
      { status: "published" },
    ),
    item(
      "winter-concert",
      0,
      DEMO.principal,
      "Winter concert",
      "Doors open at 5:30. Students come at 5:00 in a white shirt and dark trousers or skirt.",
      { status: "approved", when: { kind: "day", day: addDays(monday, 10) } },
    ),
    item(
      "museum-trip",
      0,
      DEMO.teacher,
      "Museum trip for Grade 7",
      "The bus leaves at 8:30. Bring a coat and a packed lunch.",
      {
        status: "submitted",
        audience: { scope: "grade", gradeLevel: 7, to: "parents" },
        when: { kind: "day", day: addDays(monday, 9) },
      },
    ),
    item(
      "spelling-bee",
      0,
      DEMO.homeroomTeacher,
      "Spelling bee sign-up",
      "Students can sign up in their homeroom until Wednesday. The spelling bee is in January.",
      { status: "submitted" },
    ),
    item("clean-jar", 0, DEMO.teacher, "Bring in a clean jar", "We need one for each student.", {
      status: "returned",
      note: "Which day do they need it, and what is it for?",
    }),
  ];
}

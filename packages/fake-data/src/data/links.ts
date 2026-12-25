// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import type { StaffLink } from "@school-os/contract";
import { DEMO, SCHOOL_ID, TODAY, addDays } from "./base.ts";

/** Links the office shared with all staff (issue 486); this week's lunch order ends on Friday. */
export function staffLinks(): Omit<StaffLink, "pinned">[] {
  const link = (id: string, title: string, url: string, daysAgo: number) => ({
    id,
    schoolId: SCHOOL_ID,
    title,
    url,
    addedById: DEMO.office,
    addedAt: `${addDays(TODAY, -daysAgo)}T08:00:00`,
  });
  return [
    {
      ...link("link-lunch", "Lunch order", "https://forms.example.org/lunch-order", 1),
      note: "This week's order. Send it by Thursday.",
      endsOn: addDays(TODAY, 2),
    },
    link("link-handbook", "Staff handbook", "https://drive.example.org/staff-handbook", 30),
    {
      ...link("link-training", "Training sign-up", "https://forms.example.org/training", 5),
      note: "First aid refresher in January.",
    },
  ];
}

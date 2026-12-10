// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { type Announcement, type Section, PersonId } from "@school-os/contract";
import { SCHOOL_ID, DEMO } from "./base.ts";

export function buildAnnouncements(sections: Section[]): Announcement[] {
  const algebra = sections.find((s) => s.courseName === "Algebra I")!;
  const a = (
    id: string,
    authorId: PersonId,
    audience: Announcement["audience"],
    title: string,
    body: string,
    publishedAt: string,
    urgent = false,
  ): Announcement => ({
    id,
    schoolId: SCHOOL_ID,
    authorId,
    audience,
    title,
    body,
    publishedAt,
    urgent,
  });
  return [
    a(
      "ann-conferences",
      DEMO.principal,
      { scope: "school" },
      "Parent–teacher conferences this Friday",
      "Sign up for a 15-minute slot with each teacher. Conferences run 1–6 pm on Friday, December 11.",
      "2026-12-07T10:00:00",
    ),
    a(
      "ann-trip",
      PersonId.parse("staff-social"),
      { scope: "grade", gradeLevel: 7 },
      "7th grade museum trip: permission slips due Monday",
      "The trip is on Tuesday, December 15. Please sign the slip in the backpack and send it back by Monday.",
      "2026-12-08T12:30:00",
    ),
    a(
      "ann-winter-break",
      DEMO.principal,
      { scope: "school" },
      "Winter break: December 21 to January 1",
      "School closes at noon on Friday, December 18. Classes start again on Monday, January 4.",
      "2026-12-02T09:00:00",
    ),
    a(
      "ann-quiz-moved",
      DEMO.teacher,
      { scope: "section", sectionId: algebra.id },
      "Algebra I quiz moved to Friday",
      "We need one more day on graphing, so the quiz is now on Friday.",
      "2026-12-09T07:45:00",
    ),
    a(
      "ann-storm",
      DEMO.principal,
      { scope: "school" },
      "Early dismissal: storm warning",
      "School closed at 12:30 pm on November 18 because of the storm warning. All students went home safely.",
      "2026-11-18T10:15:00",
      true,
    ),
  ];
}

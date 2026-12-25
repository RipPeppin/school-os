// Generated people only. Never load real student, parent or staff data (AGENTS.md).
import { type Project, PersonId } from "@school-os/contract";
import { SCHOOL_ID, TODAY, DEMO, addDays } from "./base.ts";

/** Staff projects in every stage; the accreditation one has gone stale. Staff work only (#31). */
export function projects(): Project[] {
  const p = (
    id: string,
    title: string,
    stage: Project["stage"],
    ownerId: PersonId,
    changedDaysAgo: number,
    extra: Partial<Project> = {},
  ): Project => ({
    id,
    schoolId: SCHOOL_ID,
    title,
    stage,
    ownerId,
    helperIds: [],
    links: [],
    comments: [],
    changedAt: `${addDays(TODAY, -changedDaysAgo)}T09:00:00`,
    labels: [],
    visibility: "staff",
    position: 0,
    ...extra,
  });
  const list = [
    p("project-winter-concert", "Winter concert", "doing", DEMO.principal, 2, {
      nextStep: "Confirm the hall booking",
      helperIds: [DEMO.homeroomTeacher, DEMO.office],
      dueOn: addDays(TODAY, 9),
      description: "Grades K–5 sing; families invited.",
      labels: ["event"],
      comments: [
        {
          authorId: DEMO.homeroomTeacher,
          at: `${addDays(TODAY, -2)}T15:10:00`,
          body: "Grade 2 has their song ready.",
        },
      ],
    }),
    p("project-science-fair", "Science fair", "idea", DEMO.teacher, 5, {
      description: "A spring fair for grades 6–12.",
      labels: ["event"],
    }),
    p("project-field-trip", "Grade 7 museum trip", "waiting", DEMO.teacher, 6, {
      waitingOn: "The museum to confirm the date",
      dueOn: addDays(TODAY, 30),
      labels: ["event"],
    }),
    p("project-accreditation", "Accreditation self-study", "doing", DEMO.principal, 20, {
      nextStep: "Draft the curriculum section",
      helperIds: [DEMO.teacher],
      dueOn: addDays(TODAY, 60),
      labels: ["admin"],
      links: [{ label: "Self-study draft", url: "https://example.com/self-study" }],
    }),
    p("project-fundraiser", "Book fair fundraiser", "done", DEMO.office, 12, {
      labels: ["fundraising"],
    }),
    p("project-open-house-flyers", "Print open house flyers", "doing", DEMO.office, 1, {
      nextStep: "Send the file to the printer",
      helperIds: [DEMO.teacher],
      dueOn: addDays(TODAY, -2),
      labels: ["event", "urgent"],
    }),
    p("project-quran-judges", "Choose Quran competition judges", "idea", DEMO.homeroomTeacher, 3, {
      labels: ["event"],
    }),
    p("project-masjid-hall", "Reserve the masjid hall", "waiting", DEMO.office, 4, {
      waitingOn: "The masjid board's reply",
      dueOn: addDays(TODAY, 5),
      labels: ["facilities", "urgent"],
    }),
    p("project-library-move", "Move the library", "idea", DEMO.principal, 8, {
      labels: ["facilities"],
    }),
    p("project-math-night", "Family math night", "doing", DEMO.teacher, 3, {
      nextStep: "Pick three games for each grade band",
      dueOn: addDays(TODAY, 14),
    }),
  ];
  // Positions follow list order within each stage.
  return list.map((x) => ({
    ...x,
    position: list.filter((y) => y.stage === x.stage).indexOf(x),
  }));
}

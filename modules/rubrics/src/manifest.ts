import type { ModuleManifest } from "@school-os/contract";

// A rubric belongs to one assignment (issue 195): teachers write it from the grading view and pick
// levels there; students see it on their work page. So no menu entry.
export const manifest = {
  id: "rubrics",
  name: "Rubrics",
  roles: ["teacher", "admin", "parent", "student"],
  pages: [
    {
      path: "/classes/$sectionId/assignments/$assignmentId/rubric",
      title: "Rubric",
      helpSlug: "rubrics",
    },
  ],
  nav: [],
  commands: [],
  records: {},
  permissions: ["rubrics.read", "rubrics.write"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;

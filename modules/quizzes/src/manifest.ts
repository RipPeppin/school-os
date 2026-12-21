import type { ModuleManifest } from "@school-os/contract";

// A quiz is an assignment handed in as "quiz" (issue 194): teachers write its questions from the
// assignment's page, and students take it from their work page. So no menu entry.
export const manifest = {
  id: "quizzes",
  name: "Quizzes",
  roles: ["teacher", "admin", "parent", "student"],
  pages: [
    {
      path: "/classes/$sectionId/assignments/$assignmentId/questions",
      title: "Quiz questions",
      helpSlug: "quizzes",
    },
  ],
  nav: [],
  commands: [],
  records: {},
  permissions: ["quizzes.read", "quizzes.write"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;

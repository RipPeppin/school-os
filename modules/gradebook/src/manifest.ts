import { hasRole, worksInClasses } from "@school-os/contract";
import type { ModuleManifest } from "@school-os/contract";
import { UsersIcon } from "lucide-react";
import { classToolIcon } from "@school-os/ui/lib/icons";

// Teachers grade their own classes; parents and students see only their own grades (docs/privacy.md).
export const manifest = {
  id: "gradebook",
  name: "Gradebook",
  roles: ["teacher", "admin", "parent", "student"],
  pages: [
    // Families' grades until issue 800; it leads to Classes now.
    { path: "/grades", helpSlug: "see-grades" },
    { path: "/classes/$sectionId/student/$studentId", helpSlug: "see-grades" },
    { path: "/classes/$sectionId/student/$studentId/grade", helpSlug: "see-grades" },
    { path: "/classes/$sectionId" },
    { path: "/classes/$sectionId/grades", helpSlug: "enter-grades" },
  ],
  nav: [
    {
      // Staff who work in classes have the roster's entry, and their children on that page.
      to: "/classes",
      labelKey: "nav.classes",
      hintKey: "navHint.grades",
      icon: UsersIcon,
      alsoKey: "nav.grades",
      helpSlug: "see-grades",
      visible: (p) => (hasRole(p, "parent") || hasRole(p, "student")) && !worksInClasses(p),
    },
  ],
  commands: [
    {
      kind: "navigate-in-class",
      to: "/classes/$sectionId/grades",
      ability: "viewWork",
      labelKey: "palette.command.gradebook",
      keywordsKey: "palette.command.gradebookKeywords",
      icon: classToolIcon.grades,
    },
  ],
  records: { class: "palette.classes", document: "palette.documents" },
  permissions: ["grades.read.own", "grades.write.class"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;

import { ClipboardListIcon } from "lucide-react";
import type { ModuleManifest } from "@school-os/contract";

// Anyone can be asked a survey; staff who run surveys send them and read their counts (issue 484).
export const manifest = {
  id: "surveys",
  name: "Surveys",
  roles: ["parent", "student", "teacher", "admin"],
  pages: [{ path: "/surveys" }],
  nav: [
    {
      to: "/surveys",
      labelKey: "nav.surveys",
      hintKey: "navHint.surveys",
      icon: ClipboardListIcon,
      helpSlug: "surveys",
    },
  ],
  commands: [],
  records: { survey: "palette.surveys" },
  permissions: ["surveys.answer", "surveys.run"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;

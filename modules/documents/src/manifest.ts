import { FileSignatureIcon } from "lucide-react";
import { hasFullAccess, type ModuleManifest } from "@school-os/contract";
export const manifest = {
  id: "documents",
  name: "Documents",
  roles: ["parent", "teacher", "admin"],
  pages: [{ path: "/documents" }],
  nav: [
    {
      to: "/documents",
      labelKey: "nav.documents",
      hintKey: "navHint.documents",
      icon: FileSignatureIcon,
      helpSlug: "documents",
      visible: (person) =>
        person.roles.includes("teacher") ||
        person.roles.includes("parent") ||
        hasFullAccess(person),
    },
  ],
  commands: [],
  records: {},
  permissions: ["documents.send", "documents.answer", "documents.setRules"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;

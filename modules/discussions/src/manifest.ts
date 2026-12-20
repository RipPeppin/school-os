import { MessagesSquareIcon } from "lucide-react";
import { hasRole } from "@school-os/contract";
import type { ModuleManifest } from "@school-os/contract";

// Staff use the class tab; students read and reply from the menu (issue 196). Parents don't take part.
export const manifest = {
  id: "discussions",
  name: "Discussions",
  roles: ["teacher", "admin", "student"],
  pages: [
    { path: "/discussions", title: "Discussions", helpSlug: "discussions" },
    { path: "/classes/$sectionId/discussions", title: "Discussions", helpSlug: "discussions" },
  ],
  nav: [
    {
      to: "/discussions",
      labelKey: "nav.discussions",
      icon: MessagesSquareIcon,
      helpSlug: "discussions",
      visible: (p) => hasRole(p, "student"),
    },
  ],
  commands: [],
  records: { discussion: "palette.discussions" },
  permissions: ["discussions.read", "discussions.write"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;

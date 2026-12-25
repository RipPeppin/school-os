import { usesStaffHub, type ModuleManifest } from "@school-os/contract";
import { senderIcon } from "@school-os/ui/lib/icons";

export const manifest = {
  id: "staff-hub",
  name: "Staff Hub",
  roles: ["teacher", "admin"],
  pages: [{ path: "/staff-hub" }],
  nav: [
    {
      to: "/staff-hub",
      labelKey: "nav.staffHub",
      hintKey: "navHint.staffHub",
      icon: senderIcon.staff,
      helpSlug: "staff-hub",
      visible: usesStaffHub,
      badge: "unread-staff",
    },
  ],
  commands: [],
  records: {
    staff: "palette.staff",
    message: "palette.messages",
    decision: "palette.decisions",
    staffGroup: "palette.staffGroups",
    channel: "palette.channels",
    document: "palette.documents",
  },
  permissions: ["staffHub.read.own", "staffHub.send"],
  events: { sends: [], receives: [] },
} as const satisfies ModuleManifest;

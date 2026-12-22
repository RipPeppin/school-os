import {
  FileDownIcon,
  FileUpIcon,
  ListTreeIcon,
  ShieldCheckIcon,
  SchoolIcon,
  SirenIcon,
  UserRoundCheckIcon,
  WebhookIcon,
} from "lucide-react";
import { hasRole, holds, type ModuleManifest } from "@school-os/contract";
import { feedbackIcon } from "@school-os/ui/lib/icons";

// Admin staff, and teachers for drills and training only (issue 541); each screen narrows further by
// permission (issue 26, docs/privacy.md). A teacher holds no admin ability, so the other entries stay hidden.
export const manifest = {
  id: "admin",
  name: "Admin",
  roles: ["admin", "teacher"],
  pages: [
    { path: "/import" },
    { path: "/exports" },
    { path: "/permissions" },
    { path: "/cover", helpSlug: "arrange-cover" },
    { path: "/webhooks" },
    { path: "/feedback" },
    { path: "/alerts", helpSlug: "send-emergency-alert" },
    { path: "/drills", helpSlug: "record-drills" },
    { path: "/standards", helpSlug: "curriculum-standards" },
    { path: "/school-settings", helpSlug: "school-settings" },
  ],
  nav: [
    {
      to: "/import",
      labelKey: "nav.import",
      icon: FileUpIcon,
      helpSlug: "import-students",
      visible: (p) => holds(p, "managePeople"),
    },
    {
      to: "/exports",
      labelKey: "nav.exports",
      icon: FileDownIcon,
      helpSlug: "export-rosters",
      visible: (p) => holds(p, "exportRecords"),
    },
    {
      to: "/permissions",
      labelKey: "nav.permissions",
      icon: ShieldCheckIcon,
      helpSlug: "staff-permissions",
      visible: (p) => holds(p, "manageRoles"),
    },
    {
      to: "/cover",
      labelKey: "nav.cover",
      icon: UserRoundCheckIcon,
      helpSlug: "arrange-cover",
      visible: (p) => holds(p, "grantCover"),
    },
    {
      to: "/webhooks",
      labelKey: "nav.webhooks",
      icon: WebhookIcon,
      helpSlug: "webhooks",
      visible: (p) => holds(p, "manageWebhooks"),
    },
    {
      to: "/feedback",
      labelKey: "nav.feedback",
      icon: feedbackIcon,
      helpSlug: "read-feedback",
      visible: (p) => holds(p, "readFeedback"),
    },
    {
      to: "/drills",
      labelKey: "nav.drills",
      icon: SirenIcon,
      helpSlug: "record-drills",
      // Every staff member marks their own attendance and follow-up (issue 541).
      visible: (p) => hasRole(p, "admin") || hasRole(p, "teacher"),
    },
    {
      to: "/standards",
      labelKey: "nav.standards",
      icon: ListTreeIcon,
      helpSlug: "curriculum-standards",
      visible: (p) => holds(p, "manageStandards"),
    },
    {
      to: "/school-settings",
      labelKey: "nav.schoolSettings",
      icon: SchoolIcon,
      helpSlug: "school-settings",
      visible: (p) => holds(p, "changeSchoolSettings"),
    },
  ],
  commands: [
    {
      kind: "navigate",
      to: "/permissions",
      labelKey: "palette.command.giveRole",
      keywordsKey: "palette.command.giveRoleKeywords",
      icon: ShieldCheckIcon,
      visible: (p) => holds(p, "manageRoles"),
    },
    {
      kind: "navigate",
      to: "/cover",
      labelKey: "palette.command.arrangeCover",
      keywordsKey: "palette.command.arrangeCoverKeywords",
      icon: UserRoundCheckIcon,
      visible: (p) => holds(p, "grantCover"),
    },
  ],
  records: { note: "palette.notes", staffGroup: "palette.staffGroups" },
  permissions: ["people.write", "people.read", "admin.permissions", "alerts.send"],
  events: { sends: ["student.enrolled", "alert.sent"], receives: [] },
} as const satisfies ModuleManifest;

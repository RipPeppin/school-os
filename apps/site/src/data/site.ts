// Every outside address the site links to, so a rename or a new domain is a one-line change.
const repoUrl = "https://github.com/Today20092/school-os";
const docsUrl = `${repoUrl}/blob/main/docs`;

export const site = {
  name: "school-os",
  description:
    "school-os puts classes, grades, attendance, messages and the calendar in one place for teachers, families and the office. Free and open source.",
  repoUrl,
  discussionsUrl: `${repoUrl}/discussions`,
  pilotUrl: `${repoUrl}/discussions/58`,
  sponsorUrl: "https://github.com/sponsors/Today20092",
  helpUrl: "https://school-os-help.ayoub-abedrabbo.workers.dev/",
  // The demo opens as the person in ?as= (apps/demo/src/host.ts); without one, as the teacher.
  demoUrl: "https://school-os-demo.ayoub-abedrabbo.workers.dev/",
  licenseUrl: `${repoUrl}/blob/main/LICENSE`,
  roadmapUrl: `${docsUrl}/roadmap.md`,
  // The owner chose to publish this address (2026-12-15); the contact section shows it.
  contactEmail: "ayoub.abedrabbo@gmail.com",
} as const;

export const nav = [
  { label: "Features", href: "/features/" },
  { label: "What's new", href: "/changes/" },
  { label: "Plans", href: "/plans/" },
  { label: "Privacy", href: "/privacy/" },
  { label: "About", href: "/about/" },
  { label: "Help", href: site.helpUrl },
] as const;

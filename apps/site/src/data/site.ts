// Every outside address the site links to, so a rename or a new domain is a one-line change.
const repoUrl = "https://github.com/Today20092/school-os";

export const site = {
  name: "school-os",
  description:
    "school-os puts classes, grades, attendance, messages and the calendar in one place for teachers, families and the office. Free and open source.",
  repoUrl,
  discussionsUrl: `${repoUrl}/discussions`,
  // shortcut: the help site is not deployed yet, so this opens its pages on GitHub; point it at the help's address when it is live (issue 465).
  helpUrl: `${repoUrl}/tree/main/apps/help/src/content/docs`,
  // shortcut: opens the README's role screens until the landing page has its own (issue 462), then becomes "#roles".
  howItWorksUrl: `${repoUrl}#a-school-day-in-school-os`,
  licenseUrl: `${repoUrl}/blob/main/LICENSE`,
} as const;

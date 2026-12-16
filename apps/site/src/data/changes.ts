// Reads the merged pull requests from `git log` (issue 580), so the What's new page needs no hand editing.

type ChangeKind = "new" | "updated";
type Change = { kind: ChangeKind; title: string; pr: number };
export type ChangeWeek = { monday: string; changes: Change[] };

/** The command whose output `parseChanges` reads: one record per commit on main, with its changed files. */
export const gitLogArgs = [
  "log",
  "--first-parent",
  "--diff-merges=first-parent",
  "--name-only",
  "--format=%x1e%cI%x1f%s%x1f%b",
];

/** Only changes to the app count; tests, docs, tooling and the site itself stay out. */
const appPaths = ["apps/web/", "apps/server/", "modules/", "packages/contract/", "packages/ui/"];
const kinds: Record<string, ChangeKind> = { feat: "new", fix: "updated", perf: "updated" };
const DAY = 86_400_000;

/** The Monday of a date's week, as YYYY-MM-DD. */
const mondayOf = (date: string) => {
  const day = new Date(`${date.slice(0, 10)}T00:00:00Z`);
  return new Date(day.getTime() - ((day.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
};

/** Groups the app's feat, fix and perf pull requests by week, newest first, for the last `weeks` weeks. */
export function parseChanges(log: string, now: Date, weeks = 12): ChangeWeek[] {
  const since = mondayOf(new Date(now.getTime() - (weeks - 1) * 7 * DAY).toISOString());
  const byWeek = new Map<string, Change[]>();

  for (const record of log.split("\x1e").slice(1)) {
    const [date = "", subject = "", rest = ""] = record.split("\x1f");
    // The body comes first, then the changed files, one per line.
    const lines = rest.split(/\r?\n/);
    // A merge commit names the pull request in its subject and holds its title in the body;
    // a squash commit holds the title in its subject, ending in "(#N)".
    const merge = /^Merge pull request #(\d+) /.exec(subject);
    const squash = /^(.*) \(#(\d+)\)$/.exec(subject);
    const title = merge ? (lines[0] ?? "") : (squash?.[1] ?? "");
    const pr = Number(merge?.[1] ?? squash?.[2]);
    const type = /^(\w+)(?:\([^)]*\))?!?: (.+)$/.exec(title.trim());
    const kind = type ? kinds[type[1] ?? ""] : undefined;
    const touchesApp = lines.some((file) => appPaths.some((path) => file.startsWith(path)));
    if (!type?.[2] || !kind || !pr || !touchesApp) continue;

    const monday = mondayOf(date);
    if (monday < since) continue;
    const text = type[2];
    const week = byWeek.get(monday) ?? [];
    week.push({ kind, title: text.charAt(0).toUpperCase() + text.slice(1), pr });
    byWeek.set(monday, week);
  }

  return [...byWeek]
    .map(([monday, changes]) => ({ monday, changes }))
    .toSorted((a, b) => b.monday.localeCompare(a.monday));
}

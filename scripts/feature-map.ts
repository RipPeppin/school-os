// The visits `pnpm verify:screen --all` makes, read from docs/agents/feature-map.md.

// "everyone" in the map's Allowed column: one person of each kind.
const EVERYONE = ["staff-principal", "staff-math", "guardian-demo-1", "student-demo-10"];
// Pages that once showed nothing below their header (#417, #387): opened as these people too.
const EMPTY_CASES: [string, string[]][] = [
  // An assignment without a rubric, for staff who can't make one and for the teacher who can.
  ["/classes/section-49/assignments/section-49-item-1/rubric", ["staff-office", "staff-math"]],
  // Staff with no class of their own.
  ["/classes", ["staff-billing"]],
];

/** A route of the map with its `$` parts filled in for `person`, as the map's introduction says. */
function fill(route: string, person: string) {
  if (route === "/work/$assignmentId") {
    return person === "guardian-demo-1"
      ? "/work/section-10-item-10?student=student-demo-k5"
      : "/work/section-51-item-1";
  }
  const item = route.endsWith("/questions") ? "section-49-quiz-1" : "section-49-item-10";
  return route.replace("$sectionId", "section-49").replace("$assignmentId", item);
}

/** Every visit --all makes: each map row's route as each Allowed and Blocked person, then the empty cases. */
export function mapVisits(markdown: string) {
  const visits: { path: string; person: string }[] = [];
  for (const [, route = "", allowed = "", blocked = ""] of markdown.matchAll(
    /^\| `(\/[^`]*)` \|[^|]*\|([^|]*)\|([^|]*)\|/gm,
  )) {
    const named = (cell: string) => [...cell.matchAll(/`([^`]+)`/g)].map(([, id = ""]) => id);
    const who = [...(allowed.trim() === "everyone" ? EVERYONE : named(allowed)), ...named(blocked)];
    for (const person of who) visits.push({ path: fill(route, person), person });
  }
  for (const [path, who] of EMPTY_CASES) for (const person of who) visits.push({ path, person });
  return visits;
}

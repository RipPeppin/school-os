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
  if (route === "/students/$studentId") return "/students/student-demo-7";
  if (route === "/work/$assignmentId") {
    return person === "guardian-demo-1"
      ? "/work/section-10-item-10?student=student-demo-k5"
      : "/work/section-51-item-1";
  }
  // Layla's World History: her own page, and her parent's child.
  if (route.startsWith("/classes/$sectionId/student/$studentId"))
    return route.replace("$sectionId", "section-55").replace("$studentId", "student-demo-10");
  const item = route.endsWith("/questions") ? "section-49-quiz-1" : "section-49-item-10";
  return route
    .replace("$sectionId", "section-49")
    .replace("$assignmentId", item)
    .replace("$groupId", "group-soccer");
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

/**
 * Whether `main` holds nothing but its heading, class tabs, breadcrumb and back links. Every screen
 * says something more, even to a person it turns away: an empty list says so, a refusal says why.
 * Runs in the browser, so it uses nothing from outside.
 */
export function nothingBelowHeader(main: Element) {
  const rest = main.cloneNode(true);
  if (!(rest instanceof Element)) return false;
  // A lone link such as "Back to the assignment" isn't content; links in a list or a card are.
  const lone = [...rest.querySelectorAll("a")].filter(
    (a) => !a.closest("li, td, article, section"),
  );
  for (const part of [...rest.querySelectorAll("header, nav, h1, h2, h3, h4, h5, h6"), ...lone]) {
    part.remove();
  }
  return !rest.textContent.trim() && !rest.querySelector("input, select, textarea, button, img");
}

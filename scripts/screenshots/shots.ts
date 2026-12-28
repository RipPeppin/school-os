// What `pnpm screenshots` makes: each screen as desktop light, desktop dark and phone.
// The people are the fake school's DEMO people (packages/fake-data/src/data/base.ts), written out
// because only apps/server may import the fake data.
const SCREENS = [
  { name: "teacher-home", route: "/", as: "staff-math" },
  { name: "teacher-gradebook", route: "/classes/section-36/grades", as: "staff-math" }, // Math 7
  { name: "parent-grades", route: "/classes?student=student-demo-10", as: "guardian-demo-1" }, // Layla, with missing work
  { name: "student-home", route: "/", as: "student-demo-7" },
  { name: "principal-home", route: "/", as: "staff-principal" },
] as const;

const LAYOUTS = [
  { suffix: "", theme: "light", viewport: { width: 1440, height: 900 }, scale: 1 },
  { suffix: "-dark", theme: "dark", viewport: { width: 1440, height: 900 }, scale: 1 },
  // Twice the pixels, so it stays sharp on a phone's screen.
  { suffix: "-phone", theme: "light", viewport: { width: 375, height: 812 }, scale: 2 },
] as const;

export const SHOTS = SCREENS.flatMap((screen) =>
  LAYOUTS.map(({ suffix, ...layout }) => ({
    ...screen,
    ...layout,
    file: `${screen.name}${suffix}.webp`,
  })),
);

/** The fake school's day and time zone (CLOCK_START in scripts/dev-agent.mjs), so dates never move. */
export const CLOCK = { at: "2026-12-09T15:00:00Z", timeZone: "America/New_York" } as const;

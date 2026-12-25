import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { getUpdates, type Highlight } from "./feed.ts";

const git = vi.hoisted(() => vi.fn<() => { status?: number; stdout: string }>());
vi.mock("node:child_process", () => ({ spawnSync: git }));

let root: string;
let dir: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "school-updates-"));
  dir = join(root, "scripts/updates");
  mkdirSync(join(dir, "notes"), { recursive: true });
  writeFileSync(join(root, "pnpm-workspace.yaml"), "");
  vi.spyOn(process, "cwd").mockReturnValue(join(root, "apps/site"));
});
afterEach(() => {
  vi.restoreAllMocks();
  git.mockReset();
  rmSync(root, { recursive: true, force: true });
});

function history(...log: string[]) {
  mkdirSync(join(root, ".git"));
  git
    .mockReturnValueOnce({ status: 0, stdout: "false\n" })
    .mockReturnValueOnce({ status: 0, stdout: log.join("") });
}
const day = "2026-12-23";
const record = (subject: string, body: string, files: string, date = day, sha = "abcdef") =>
  ["", sha, date + "T23:55:00-05:00", subject, body, "\n" + files + "\n"].join("\0");
const note = {
  date: "2026-12-20",
  kind: "new",
  en: { title: "School calendar", detail: "See events for your class." },
  ar: { title: "التقويم المدرسي", detail: "اطّلع على فعاليات صفك." },
} satisfies Omit<Highlight, "prs">;
const file = (name: string, data: unknown) => writeFileSync(join(dir, name), JSON.stringify(data));

test("counts distinct app merges and squashes on their own calendar day, including Sundays", () => {
  history(
    record(
      "Merge pull request #1 from a/b",
      "feat: show attendance at once",
      "apps/web/src/main.tsx",
    ),
    record("fix(grades)!: keep early work (#2)", "", "modules/gradebook/a.ts", "2026-12-20"),
    record("Merge pull request #3 from a/b", "perf: batch saves", "apps/server/src/a.ts"),
    record("feat: support exporting grades (#4)", "", "packages/contract/src/grades.ts"),
    record("fix: menu (#5)", "", "packages/ui/src/menu.tsx"),
    record("feat: direct push", "", "modules/a.ts"),
    record("feat: duplicate (#4)", "", "modules/a.ts", "2026-12-19"),
    record("feat: old (#6)", "", "apps/web/src/main.tsx", "2026-08-01"),
  );
  expect(getUpdates().activity).toEqual([
    { date: day, prs: [1, 3, 4, 5] },
    { date: "2026-12-20", prs: [2] },
    { date: "2026-08-01", prs: [6] },
  ]);
  expect(git).toHaveBeenLastCalledWith(
    "git",
    expect.arrayContaining(["--first-parent", "--diff-merges=first-parent"]),
    expect.objectContaining({ cwd: root }),
  );
});

test("excludes tests, tools, site, docs, CI, opt-outs and app paths in commit prose", () => {
  history(
    record(
      "Merge pull request #1 from a/b",
      "feat: announcements\napps/web/src/a.ts",
      "apps/site/src/index.astro",
    ),
    record("test: menus (#2)", "", "apps/web/src/main.tsx"),
    record(
      "fix: tests (#3)",
      "",
      "apps/web/e2e/a.ts\napps/server/src/testing.ts\nmodules/a/src/foo.test.tsx\npackages/ui/src/__tests__/menu.ts",
    ),
    record(
      "feat: docs (#4)",
      "",
      "docs/grades.md\n.github/workflows/build.yml\nscripts/dev.ts\napps/server/load.ts\nmodules/a/scripts/dev.ts",
    ),
    record("fix: grades [skip updates] (#5)", "", "apps/server/src/grades.ts"),
  );
  expect(getUpdates()).toEqual({ activity: [], highlights: [] });
});

test("groups one task per day, keeps different actions and omits commit text and unproven timings", () => {
  history(
    record(
      "Merge pull request #42 from a/b",
      "fix: save PRIVATE $(exit 1)",
      "modules/attendance/src/hooks.ts",
    ),
    record("fix(attendance): saving PRIVATE (#41)", "", "apps/web/src/main.tsx"),
    record("feat: add attendance export (#40)", "", "apps/web/src/main.tsx"),
    record("perf: load attendance 50% faster (#39)", "", "apps/server/src/attendance.ts"),
    record("fix: save attendance (#38)", "", "apps/web/src/main.tsx", "2026-12-20"),
  );
  const updates = getUpdates();
  expect(updates.highlights).toHaveLength(4);
  expect(updates.highlights[0]).toMatchObject({
    kind: "fixed",
    prs: [41, 42],
    en: { detail: expect.stringContaining("saving attendance") },
    ar: { detail: expect.stringContaining("حفظ الحضور") },
  });
  expect(updates.highlights[1]).toMatchObject({
    kind: "new",
    prs: [40],
    en: { detail: expect.stringContaining("exporting attendance") },
  });
  expect(JSON.stringify(updates)).not.toMatch(/PRIVATE|exit|50%|benchmark|fix:|feat:/);
  expect(git).toHaveBeenCalledTimes(2);
});

test("names school behavior, distinguishes offline work and leaves unknown internals in activity", () => {
  history(
    record("feat: a page for each student (#51)", "", "modules/roster/src/page.tsx"),
    record(
      "feat: take out or put back a sent item in the memo (#52)",
      "",
      "apps/server/src/memo.ts",
    ),
    record("fix: show teacher announcements on Home (#53)", "", "modules/home/src/hooks.ts"),
    record("fix: save grades offline (#54)", "", "modules/gradebook/src/hooks.ts"),
    record("fix: save grades (#55)", "", "modules/gradebook/src/hooks.ts"),
    record("fix: database connection (#56)", "", "apps/server/src/db/index.ts"),
  );
  const { highlights, activity } = getUpdates();
  expect(activity).toEqual([{ date: day, prs: [51, 52, 53, 54, 55, 56] }]);
  expect(highlights.map((h) => h.en.detail)).toEqual([
    "Each student has a page of their own.",
    "A sent memo item can be taken out and put back.",
    "Announcements from teachers now appear on Home.",
    "Fixed a problem with saving grades without an internet connection.",
    "Fixed a problem with saving grades.",
  ]);
  expect(highlights.map((h) => h.ar.detail)).toContain("لكل طالب الآن صفحة خاصة به.");
});

test("negated and qualified titles never promise the opposite behavior", () => {
  history(
    record("fix: do not show teacher announcements on Home (#61)", "", "apps/web/src/main.tsx"),
    record(
      "fix: show teacher announcements on Home only to staff (#62)",
      "",
      "apps/web/src/main.tsx",
    ),
    record("feat: hide the page for each student (#63)", "", "modules/roster/src/page.tsx"),
    record("feat: disallow saving grades (#64)", "", "modules/gradebook/src/hooks.ts"),
    record(
      "feat: support saving grades only for admins (#65)",
      "",
      "modules/gradebook/src/hooks.ts",
    ),
    record(
      "feat: hide the option to take out or put back a sent item in the memo (#66)",
      "",
      "apps/server/src/memo.ts",
    ),
  );
  const { highlights } = getUpdates();
  expect(highlights.map((h) => h.kind)).toEqual(["fixed", "improved", "improved", "improved"]);
  expect(JSON.stringify(highlights)).not.toMatch(
    /now appear|تظهر إعلانات|page of their own|صفحة خاصة|sent memo item|حذف بند|new option|خيار جديد/,
  );
});

test("features and performance work keep their offline context in both languages", () => {
  const path = "modules/gradebook/src/hooks.ts";
  history(
    record("feat: support saving grades offline (#71)", "", path),
    record("feat: support saving grades (#72)", "", path),
    record("perf: save grades offline (#73)", "", path),
    record("perf: save grades (#74)", "", path),
  );
  const { highlights } = getUpdates();
  expect(highlights.map((h) => h.kind)).toEqual(["new", "new", "improved", "improved"]);
  expect(highlights.map((h) => h.en.detail.includes("without an internet connection"))).toEqual([
    true,
    false,
    true,
    false,
  ]);
  expect(highlights.map((h) => h.ar.detail.includes("دون اتصال بالإنترنت"))).toEqual([
    true,
    false,
    true,
    false,
  ]);
});

test("recognizes class registers and the staff projects board without confusing technical terms", () => {
  history(
    record("fix: register service worker (#81)", "", "apps/web/src/service-worker.ts"),
    record("fix: save the class register (#82)", "", "apps/web/src/main.tsx"),
    record("fix: projects board (#83)", "", "modules/projects/src/board.tsx"),
    record("fix: query projection (#84)", "", "apps/server/src/db/query.ts"),
  );
  expect(getUpdates().highlights).toMatchObject([
    { prs: [82], en: { title: "Attendance" } },
    {
      prs: [83],
      en: { detail: expect.stringContaining("school projects") },
      ar: { detail: expect.stringContaining("مشاريع المدرسة") },
    },
  ]);
});

test("attendance wording covers both staff drills and groups without assuming a class", () => {
  history(
    record("fix: correct staff attendance for drills (#301)", "", "apps/server/src/drills.ts"),
    record("fix: correct group attendance (#302)", "", "apps/server/src/groups.ts"),
  );
  expect(getUpdates().highlights).toMatchObject([
    {
      prs: [302, 301],
      en: { detail: "Fixed a problem with recording attendance." },
      ar: { detail: "أُصلحت مشكلة في تسجيل الحضور." },
    },
  ]);
});

test("distinguishes signing in from school conversations and technical messages", () => {
  const path = "apps/web/src/components/SignIn.tsx";
  history(
    record("fix: show an error message on sign in (#85)", "", path),
    record("fix: signing out on shared devices (#86)", "", path),
    record("fix: error messages on password reset (#87)", "", path),
    record("fix: signing in on a phone (#88)", "", path),
    record("fix: send messages to families (#89)", "", "modules/messages/src/hooks.ts"),
  );
  expect(getUpdates().highlights).toMatchObject([
    { prs: [88, 85], en: { title: "Sign in" }, ar: { title: "تسجيل الدخول" } },
    { prs: [89], en: { title: "Messages" }, ar: { title: "الرسائل" } },
  ]);
});

test("uses the actual school task, not the audience, grade level or an arbitrary verb", () => {
  const path = "apps/web/src/main.tsx";
  history(
    record("feat: add student surveys (#90)", "", path),
    record("fix: show survey results by grade level (#91)", "", path),
    record("fix: show survey results for grade 5 (#92)", "", path),
    record("fix: sending replies in Staff Hub (#93)", "", path),
    record("fix: edit a conversation in Staff Hub (#94)", "", path),
    record("fix: export the grade 5 calendar (#95)", "", path),
  );
  expect(getUpdates().highlights).toMatchObject([
    { prs: [90], en: { title: "Surveys" }, ar: { title: "الاستبيانات" } },
    {
      prs: [92, 91],
      en: { detail: expect.stringContaining("survey results") },
      ar: { detail: expect.stringContaining("نتائج الاستبيان") },
    },
    {
      prs: [93],
      en: { detail: expect.stringContaining("replies in Staff Hub") },
      ar: { detail: expect.stringContaining("الردود في ملتقى الموظفين") },
    },
    {
      prs: [94],
      en: { detail: expect.stringContaining("conversation with colleagues") },
      ar: { detail: expect.stringContaining("محادثة مع الزملاء") },
    },
    { prs: [95], en: { title: "Calendar" }, ar: { title: "التقويم" } },
  ]);
});

test("keeps incidental words, technical changes and competing tasks in activity only", () => {
  const titles = [
    "fix: worker messages in the changelog",
    "fix: save passwords",
    "fix: student access for grade 5",
    "feat: simplify assignments and quizzes",
    "fix: validation messages",
    "fix: messaging queue in a service worker",
    "fix: cache invalidation for reassignments",
    "fix: standardized homepage filenames",
    "fix: grade-level selector",
    "fix: save grade level",
    "fix: show a validation message on save",
    "fix: signing keys",
    "fix: signing out of the app",
    "fix: update error message",
  ];
  history(
    ...titles.map((title, i) =>
      record(title + " (#" + (100 + i) + ")", "", "modules/gradebook/src/hooks.ts"),
    ),
  );
  const { highlights, activity } = getUpdates();
  expect(highlights).toEqual([]);
  expect(activity[0]?.prs).toHaveLength(titles.length);
});

test("only uses a module path for a supported action when the source is unambiguous", () => {
  const staff = "modules/staff-hub/src/hooks.ts";
  const grades = "modules/gradebook/src/hooks.ts";
  history(
    record("fix: send a reply (#121)", "", staff),
    record("fix: send a reply (#122)", "", grades),
    record("fix: send a reply (#123)", "", staff + "\n" + grades),
    record("fix: save offline (#124)", "", grades),
  );
  expect(getUpdates().highlights).toMatchObject([
    { prs: [121], en: { title: "Staff Hub" } },
    { prs: [124], en: { title: "Grades" } },
  ]);
});

test("honors the exact backfill boundary and counts each reviewed source on its own merge day", () => {
  file("highlights.json", [{ ...note, prs: [70, 500] }]);
  file("notes/951.json", note);
  history(
    record("feat: add attendance export (#951)", "", "apps/web/src/main.tsx"),
    record("fix: grades (#950)", "", "apps/web/src/main.tsx"),
    record(
      "Merge pull request #939 from a/b",
      "feat: site",
      "apps/site/src/nav.ts",
      day,
      "f2ecef4988d388da646db25823137d36eab4d666",
    ),
    record("fix: attendance (#920)", "", "modules/attendance/src/hooks.ts"),
    record("docs: help (#500)", "", "apps/help/src/content/docs/a.md", "2026-12-12"),
    record("Calendar (#70)", "", "modules/calendar/src/main.ts", "2026-12-09"),
  );
  const result = getUpdates();
  expect(result.highlights.map((item) => item.prs)).toEqual([[951], [950], [70, 500]]);
  expect(result.highlights[0]).toEqual({ ...note, prs: [951], date: day });
  expect(result.activity).toEqual([
    { date: day, prs: [951, 950, 920] },
    { date: "2026-12-12", prs: [500] },
    { date: "2026-12-09", prs: [70] },
  ]);
});

test("Docker without .git and shallow clones have only the bundled notes and known activity", () => {
  expect(getUpdates()).toEqual({ highlights: [], activity: [] });
  const item = {
    ...note,
    prs: [1, 2],
    kind: "faster",
    benchmark: {
      before: [42, 41],
      after: [20, 23],
      unit: "ms",
      source: "/how-its-built/#performance",
      en: "Class test",
      ar: "اختبار الصف",
    },
  } satisfies Highlight;
  file("highlights.json", [item]);
  file("notes/3.json", note);
  const expected = {
    highlights: [item, { ...note, prs: [3] }],
    activity: [{ date: note.date, prs: [1, 2, 3] }],
  };
  expect(getUpdates()).toEqual(expected);
  expect(git).not.toHaveBeenCalled();
  mkdirSync(join(root, ".git"));
  git.mockReturnValueOnce({ stdout: "true\n" });
  expect(getUpdates()).toEqual(expected);
  expect(git).toHaveBeenCalledTimes(1);
});

test("rejects ambiguous sources, invalid dates, missing translations and unsafe benchmark links", () => {
  file("highlights.json", [{ ...note, prs: [1, 1] }]);
  expect(getUpdates).toThrow(/Duplicate/);
  for (const invalid of [
    { date: "2026-02-30" },
    { ar: { title: "", detail: "" } },
    {
      benchmark: {
        before: [1],
        after: [0],
        unit: "ms",
        source: "javascript:alert(1)",
        en: "Test",
        ar: "تجربة",
      },
    },
  ]) {
    file("highlights.json", [{ ...note, prs: [1], ...invalid }]);
    expect(getUpdates).toThrow(/invalid|too_small/i);
  }
});

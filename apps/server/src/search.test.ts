// Palette search (issue 476). The name matching runs anywhere; the rest needs PostgreSQL: set
// CONTROL_DATABASE_URL (CI does). Each person finds exactly the students and classes the older
// procedures already show them (me, sections, roster), and no one else (docs/privacy.md).
import { ORPCError } from "@orpc/client";
import { type ApiClient, hasRole, type Person, type PersonId } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { searchKey } from "./search.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

describe("searchKey", () => {
  it("ignores case, accents, harakat and tatweel, and treats alef forms and ة/ه alike", () => {
    expect(searchKey("  José  ÉMILE ")).toBe("jose emile");
    expect(searchKey("مُحَمَّد")).toBe(searchKey("محمد"));
    expect(searchKey("مـحـمد")).toBe(searchKey("محمد"));
    for (const alef of ["أحمد", "إحمد", "آحمد", "ٱحمد"]) expect(searchKey(alef)).toBe("احمد");
    expect(searchKey("فاطمة")).toBe(searchKey("فاطمه"));
  });
});

describePostgres("palette search on PostgreSQL", () => {
  let as: (personId?: string) => ApiClient;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("search");
  let students: Person[];
  let courseNames: string[];

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    const { app } = await import("./app.ts");
    const { seed } = await import("./db/seed.ts");
    const data = await seed({ hostname: "localhost", databaseUrl: dbs.url("school") });
    as = serverAs(() => app);
    students = data.people.filter((p) => hasRole(p, "student"));
    courseNames = [...new Set(data.sections.map((s) => s.courseName))];
  }, 120_000);
  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const search = (who: string, query: string) => as(who).core.search({ query });
  const ids = (found: { id: string }[]) => found.map((f) => f.id).toSorted();

  /** Every student found by searching each student's full name, and every class by each class name. */
  async function everythingFound(who: string) {
    const people = new Set<string>();
    const classes = new Set<string>();
    for (const s of students) {
      for (const r of await search(who, `${s.givenName} ${s.familyName}`))
        (r.kind === "student" ? people : classes).add(r.id);
    }
    for (const name of courseNames) {
      for (const r of await search(who, name)) (r.kind === "student" ? people : classes).add(r.id);
    }
    return { people: [...people].toSorted(), classes: [...classes].toSorted() };
  }

  /** What the person sees already: their own children or self, and their classes' rosters. */
  async function alreadySeen(who: string) {
    const api = as(who);
    const me = await api.core.me();
    const staff = hasRole(me.person, "teacher") || hasRole(me.person, "admin");
    const sections = staff ? await api.core.sections({}) : [];
    const rosters = await Promise.all(
      sections.map((s) => api.core.roster({ sectionId: s.id }).catch(() => [])),
    );
    return {
      people: [...new Set([...me.students, ...rosters.flat()].map((p) => p.id))].toSorted(),
      classes: sections.map((s) => s.id).toSorted(),
    };
  }

  it.each([
    ["principal", DEMO.principal],
    ["office", DEMO.office],
    ["teacher", DEMO.teacher],
    ["teacher who is also a parent", DEMO.teacherParent],
    ["teaching assistant", DEMO.assistant],
    ["parent", DEMO.parent],
  ])("a %s finds exactly the students and classes they already see", async (_, who) => {
    const seen = await alreadySeen(who);
    expect(seen.people.length).toBeGreaterThan(0);
    expect(await everythingFound(who)).toEqual(seen);
  });

  const fullName = (id: PersonId) => {
    const s = students.find((p) => p.id === id)!;
    return `${s.givenName} ${s.familyName}`;
  };

  it("opens a child on the parent's home page, a student's own on Home, staff's on a class", async () => {
    expect(await search(DEMO.parent, fullName(DEMO.studentK5))).toEqual([
      expect.objectContaining({ id: DEMO.studentK5, href: `/?student=${DEMO.studentK5}` }),
    ]);
    expect(await search(DEMO.student612, fullName(DEMO.student612))).toEqual([
      expect.objectContaining({ id: DEMO.student612, href: "/" }),
    ]);
    const geometry = (await as(DEMO.teacher).core.sections({})).find(
      (s) => s.courseName === "Geometry",
    )!;
    const pupil = geometry.studentIds[0]!;
    expect((await search(DEMO.teacher, fullName(pupil))).find((r) => r.id === pupil)).toEqual(
      expect.objectContaining({
        kind: "student",
        href: expect.stringMatching(/^\/classes\/[^/]+\/people$/),
      }),
    );
    expect((await search(DEMO.teacher, "Geometry")).find((r) => r.id === geometry.id)).toEqual(
      expect.objectContaining({ kind: "class", href: `/classes/${geometry.id}` }),
    );
  });

  it("a parent searching a classmate of their child finds nothing", async () => {
    const children = (await as(DEMO.parent).core.me()).students.map((s) => s.id);
    const sections = await as(DEMO.principal).core.sections({});
    const classOfChild = sections.find((s) => s.studentIds.includes(DEMO.student612))!;
    const classmate = students.find(
      (s) => classOfChild.studentIds.includes(s.id) && !children.includes(s.id),
    )!;
    expect(await search(DEMO.parent, `${classmate.givenName} ${classmate.familyName}`)).toEqual([]);
    // The principal finds the same name, so the empty answer is the rule, not a typo.
    expect(
      ids(await search(DEMO.principal, `${classmate.givenName} ${classmate.familyName}`)),
    ).toContain(classmate.id);
  });

  it("a second household's guardian finds only their own child", async () => {
    const t = index.schoolSchema;
    const [split] = await index
      .schoolDb(dbs.url("school"))
      .select()
      .from(t.guardianship)
      .where(eq(t.guardianship.separateHousehold, true));
    expect(await everythingFound(split!.guardianId)).toEqual({
      people: [split!.studentId],
      classes: [],
    });
  });

  it("a student finds only themself, Billing no one, and staff with no role are refused", async () => {
    expect(await everythingFound(DEMO.student612)).toEqual({
      people: [DEMO.student612],
      classes: [],
    });
    expect(await everythingFound(DEMO.billing)).toEqual({ people: [], classes: [] });
    const refused = await search(DEMO.newStaff, fullName(DEMO.student612)).catch((e: unknown) => e);
    expect(refused instanceof ORPCError && refused.code).toBe("FORBIDDEN");
  });

  it("returns at most 10, finds Arabic and English names with or without marks, and wants 2 letters", async () => {
    // Most of the school has an "a" and an "l" in their names.
    expect((await search(DEMO.principal, "al")).length).toBe(10);
    const named = students.find((s) => s.arabicName)!;
    const [first = ""] = named.arabicName!.split(" ");
    // Harakat on every letter, and the alef forms swapped, still find them.
    const marked = first
      .split("")
      .map((c) => (c === "ا" ? "أ" : `${c}َ`))
      .join("");
    expect(ids(await search(DEMO.principal, `${marked} ${named.familyName}`))).toContain(named.id);
    const accented = named.givenName.replace(/a/, "á").replace(/e/, "é");
    expect(ids(await search(DEMO.principal, `${accented} ${named.familyName}`))).toContain(
      named.id,
    );
    // Marks with no letters would match every name once the marks are gone.
    expect(await search(DEMO.principal, "\u064B\u064B")).toEqual([]);
    const refused = await search(DEMO.principal, "a").catch((e: unknown) => e);
    expect(refused instanceof ORPCError && refused.code).toBe("BAD_REQUEST");
  });
});

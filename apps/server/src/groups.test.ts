// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does). Issue 483: groups that aren't classes. A
// support group says something about a student's needs, so only its staff, the people who manage
// groups, and those who already see a student see that student in it (docs/privacy.md).
import { ORPCError } from "@orpc/server";
import { DEFAULT_GROUP_KINDS } from "@school-os/contract";
import { eq } from "drizzle-orm";
import { DEMO, generateDataset } from "@school-os/fake-data";
import { afterAll, beforeAll, expect, it } from "vitest";
import { describePostgres } from "./testing.ts";
import { serverAs, suiteDatabases } from "./test-databases.ts";

describePostgres("groups on PostgreSQL", () => {
  let app: typeof import("./app.ts").app;
  let index: typeof import("./db/index.ts");
  const dbs = suiteDatabases("groups");
  const data = generateDataset();
  const reading = data.groups.find((g) => g.id === "group-reading")!;
  // A parent, and only a parent, whose one child in any group is in the reading group.
  const inGroups = (id: string) => data.groups.filter((g) => g.studentIds.some((s) => s === id));
  const { guardianId: otherParent, studentId: otherChild } = data.guardianships.find(
    (g) =>
      g.guardianId !== DEMO.parent &&
      data.people.find((p) => p.id === g.guardianId)?.roles.join() === "parent" &&
      data.guardianships
        .filter((x) => x.guardianId === g.guardianId)
        .flatMap((x) => inGroups(x.studentId)).length === 1 &&
      inGroups(g.studentId)[0] === reading,
  )!;

  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("a") });
  }, 120_000);

  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );
  /** Each group the person sees, with the students they see in it. */
  const seen = async (personId: string) =>
    Object.fromEntries(
      (await as(personId).groups.list()).groups.map((g) => [g.id, g.studentIds.length]),
    );

  it("shows a support group only to its staff, managers and those who already see a student", async () => {
    const all = { "group-hifdh": 6, "group-reading": 4, "group-soccer": 10 };
    expect(await seen(DEMO.principal)).toEqual(all);
    // The office sees every student already; the reading group's teacher runs it.
    expect(await seen(DEMO.office)).toEqual(all);
    expect(await seen(DEMO.homeroomTeacher)).toEqual(all);
    // A teacher with none of the reading group in class sees open groups, never the support group.
    expect(await seen(DEMO.teacher)).toEqual({ "group-hifdh": 6, "group-soccer": 10 });
    // A family sees only its own children, in only the groups they are in.
    expect(await seen(DEMO.parent)).toEqual({
      "group-hifdh": 1,
      "group-reading": 1,
      "group-soccer": 1,
    });
    expect(await seen(otherParent)).toEqual({ "group-reading": 1 });
    expect(await seen(DEMO.student612)).toEqual({ "group-hifdh": 1, "group-soccer": 1 });
    expect(await seen(DEMO.studentHigh)).toEqual({});
    // Billing sees no class lists, so no support group either.
    expect(await seen(DEMO.billing)).toEqual({ "group-hifdh": 6, "group-soccer": 10 });

    // A family gets names, never another family's children or anyone's contact details.
    const family = await as(otherParent).groups.list();
    expect(family.groups[0]?.studentIds).toEqual([otherChild]);
    expect(family.people.map((p) => p.id)).not.toContain(DEMO.studentK5);
    expect(family.people.some((p) => "email" in p || "phone" in p)).toBe(false);
  });

  it("lets only managers change groups and kinds, logs each change, and keeps kinds in use", async () => {
    const draft = {
      name: "Chess club",
      kindId: "activity",
      ownerId: DEMO.teacher,
      studentIds: [DEMO.student612],
      staffIds: [DEMO.teacher],
      schedule: { days: [5], startsAt: 900, endsAt: 960, room: "Room 12" },
    };
    expect(await code(as(DEMO.teacher).groups.save(draft))).toBe("FORBIDDEN");
    expect(await code(as(DEMO.office).groups.save(draft))).toBe("FORBIDDEN");
    expect(await code(as(DEMO.parent).groups.delete({ id: reading.id }))).toBe("FORBIDDEN");
    expect(await code(as(DEMO.teacher).groups.saveKinds({ kinds: [...DEFAULT_GROUP_KINDS] }))).toBe(
      "FORBIDDEN",
    );

    const principal = as(DEMO.principal);
    // Members must be students, and the people who run it staff; the kind must be the school's.
    expect(await code(principal.groups.save({ ...draft, studentIds: [DEMO.teacher] }))).toBe(
      "BAD_REQUEST",
    );
    expect(await code(principal.groups.save({ ...draft, staffIds: [DEMO.parent] }))).toBe(
      "BAD_REQUEST",
    );
    expect(await code(principal.groups.save({ ...draft, kindId: "nope" }))).toBe("BAD_REQUEST");
    expect(
      await code(principal.groups.save({ ...draft, schedule: { ...draft.schedule, endsAt: 800 } })),
    ).toBe("BAD_REQUEST");

    const chess = await principal.groups.save(draft);
    // A changed member reaches everyone who reads the group.
    await principal.groups.save({ ...chess, studentIds: [DEMO.student612, DEMO.studentK5] });
    expect(
      (await as(DEMO.parent).groups.list()).groups.find((g) => g.id === chess.id)?.studentIds,
    ).toEqual([DEMO.student612, DEMO.studentK5]);

    // The support kind is in use, so it can't go; renaming it and adding a kind can.
    const kinds = (await principal.groups.list()).kinds;
    expect(
      await code(principal.groups.saveKinds({ kinds: kinds.filter((k) => k.id !== "support") })),
    ).toBe("BAD_REQUEST");
    const renamed = [
      ...kinds.map((k) => (k.id === "support" ? { ...k, name: "Learning support" } : k)),
      { id: "team", name: "Team", private: false },
    ];
    expect((await principal.groups.saveKinds({ kinds: renamed })).kinds).toEqual(renamed);
    expect((await principal.groups.list()).kinds).toEqual(renamed);

    await principal.groups.delete({ id: chess.id });
    expect(await code(principal.groups.delete({ id: chess.id }))).toBe("NOT_FOUND");
    const { db } = await (await import("./admin.ts")).connect(data.school.id);
    const { auditEntry } = index.schoolSchema;
    const log = await db.select().from(auditEntry).where(eq(auditEntry.subjectId, chess.id));
    expect(
      log.map((e) => `${e.action} ${e.actorId}`).toSorted((a, b) => a.localeCompare(b)),
    ).toEqual([
      `group.deleted ${DEMO.principal}`,
      `group.saved ${DEMO.principal}`,
      `group.saved ${DEMO.principal}`,
    ]);
  });
});

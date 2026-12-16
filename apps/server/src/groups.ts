// Groups that aren't classes (issue 483): who sees which part of a group is groupFor's, in the
// contract; who may change them is access.ts's. Every change is logged with what it replaced.
import { ORPCError } from "@orpc/server";
import {
  canSeeStudent,
  groupFor,
  GroupPerson,
  hasRole,
  mayManageGroups,
  type PersonId,
  StudentGroup,
} from "@school-os/contract";
import { and, asc, eq, inArray } from "drizzle-orm";
import { authed, can, factsOf, inForceOn, mustExist, namedInGroups, present } from "./access.ts";
import * as audit from "./audit.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = authed;
const g = t.studentGroup;

// present drops nulls, and a group with no schedule keeps its null.
const toGroup = (row: typeof g.$inferSelect) =>
  StudentGroup.parse({ ...present(row), schedule: row.schedule });
const refuse = (message: string) => new ORPCError("BAD_REQUEST", { message });

async function kindsOf(db: SchoolDb, schoolId: string) {
  const [school] = await db
    .select({ kinds: t.school.groupKinds })
    .from(t.school)
    .where(eq(t.school.id, schoolId));
  return mustExist(school).kinds;
}

/** Each student's classes today, for canSeeStudent. */
async function classesToday(db: SchoolDb, studentIds: PersonId[], today: string) {
  const rows = studentIds.length
    ? await db
        .select({ personId: t.sectionMember.personId, sectionId: t.sectionMember.sectionId })
        .from(t.sectionMember)
        .where(
          and(
            eq(t.sectionMember.kind, "student"),
            inArray(t.sectionMember.personId, studentIds),
            inForceOn(t.sectionMember.startsOn, t.sectionMember.endsOn, today),
          ),
        )
    : [];
  const map = new Map<PersonId, (typeof rows)[number]["sectionId"][]>();
  for (const r of rows) map.set(r.personId, [...(map.get(r.personId) ?? []), r.sectionId]);
  return map;
}

/** Staff by role or by a staff group filled by hand, as projects.ts counts them. */
const isStaffRow = (p: { id: PersonId; roles: string[] }, named: Set<PersonId>) =>
  p.roles.includes("teacher") || p.roles.includes("admin") || named.has(p.id);

export const groups = {
  list: os.groups.list.handler(async ({ context }) => {
    const { db, schoolId, viewer, today } = context;
    const facts = await factsOf(context);
    const kinds = await kindsOf(db, schoolId);
    const rows = (await db.select().from(g).orderBy(asc(g.name))).map(toGroup);
    const classes = await classesToday(
      db,
      [...new Set(rows.flatMap((r) => r.studentIds))],
      today,
    );
    const seen = new Map<PersonId, boolean>();
    const sees = (id: PersonId) => {
      let ok = seen.get(id);
      if (ok === undefined) seen.set(id, (ok = canSeeStudent(facts, id, classes.get(id) ?? [])));
      return ok;
    };
    const visible = rows.flatMap((row) => {
      const shown = groupFor(
        facts,
        row,
        kinds.find((k) => k.id === row.kindId),
        sees,
      );
      return shown ? [shown] : [];
    });
    const named = new Set(visible.flatMap((v) => [v.ownerId, ...v.staffIds, ...v.studentIds]));
    const manages = mayManageGroups(viewer);
    const staffGroups = manages ? await db.select().from(t.staffGroup) : [];
    const inStaffGroups = new Set(namedInGroups(staffGroups));
    // Someone who manages groups picks from every student and staff member; anyone else gets names only for what they see.
    const people = manages
      ? (await db.select().from(t.person)).filter(
          (p) => named.has(p.id) || hasRole(p, "student") || isStaffRow(p, inStaffGroups),
        )
      : named.size
        ? await db
            .select()
            .from(t.person)
            .where(inArray(t.person.id, [...named]))
        : [];
    return {
      groups: visible,
      kinds,
      people: people.map((p) => GroupPerson.parse(present(p))),
    };
  }),

  save: os.groups.save.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    can.manageGroups(viewer);
    return audit.change(db, async (tx) => {
      const [before] = input.id ? await tx.select().from(g).where(eq(g.id, input.id)) : [];
      if (input.id && !before) throw new ORPCError("NOT_FOUND");
      const kinds = await kindsOf(tx, schoolId);
      if (!kinds.some((k) => k.id === input.kindId)) throw refuse("Choose one of the school's kinds.");
      const group: StudentGroup = {
        ...input,
        id: input.id ?? `group-${crypto.randomUUID()}`,
        schoolId,
        studentIds: [...new Set(input.studentIds)],
        staffIds: [...new Set(input.staffIds)],
      };
      const ids = [...new Set([group.ownerId, ...group.staffIds, ...group.studentIds])];
      const people = await tx
        .select({ id: t.person.id, roles: t.person.roles })
        .from(t.person)
        .where(inArray(t.person.id, ids));
      const staffGroups = await tx.select({ members: t.staffGroup.members }).from(t.staffGroup);
      const named = new Set(namedInGroups(staffGroups));
      const byId = new Map(people.map((p) => [p.id, p]));
      const staff = (id: PersonId) => {
        const p = byId.get(id);
        return !!p && !p.roles.includes("student") && isStaffRow(p, named);
      };
      if (!group.studentIds.every((id) => byId.get(id)?.roles.includes("student")))
        throw refuse("Only students can be a group's members.");
      if (!staff(group.ownerId) || !group.staffIds.every(staff))
        throw refuse("A group's owner and the people who run it must be staff.");
      const { id, ...values } = group;
      await tx.insert(g).values(group).onConflictDoUpdate({ target: g.id, set: values });
      return {
        result: group,
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: id,
          action: "group.saved",
          before: before ? toGroup(before) : null,
          after: group,
        },
      };
    });
  }),

  delete: os.groups.delete.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    can.manageGroups(viewer);
    return audit.change(db, async (tx) => {
      const [before] = await tx.select().from(g).where(eq(g.id, input.id));
      if (!before) throw new ORPCError("NOT_FOUND");
      await tx.delete(g).where(eq(g.id, before.id));
      return {
        result: { ok: true },
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: before.id,
          action: "group.deleted",
          before: toGroup(before),
        },
      };
    });
  }),

  saveKinds: os.groups.saveKinds.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    can.manageGroups(viewer);
    const { kinds } = input;
    if (new Set(kinds.map((k) => k.id)).size !== kinds.length)
      throw refuse("Each kind needs its own ID.");
    if (new Set(kinds.map((k) => k.name.toLowerCase())).size !== kinds.length)
      throw refuse("Each kind needs its own name.");
    return audit.change(db, async (tx) => {
      const before = await kindsOf(tx, schoolId);
      const used = await tx.selectDistinct({ kindId: g.kindId }).from(g);
      if (used.some((u) => !kinds.some((k) => k.id === u.kindId)))
        throw refuse("A kind that groups still use can't be removed.");
      await tx.update(t.school).set({ groupKinds: kinds }).where(eq(t.school.id, schoolId));
      return {
        result: { kinds },
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: schoolId,
          action: "groupKinds.saved",
          before,
          after: kinds,
        },
      };
    });
  }),
};

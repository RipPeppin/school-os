import { ORPCError } from "@orpc/server";
import {
  holds,
  nameTarget,
  type SchoolHit,
  type NameTarget,
  type PersonId,
} from "@school-os/contract";
import { and, eq, isNull, sql } from "drizzle-orm";
import { authed, mustExist, type Viewing } from "./access.ts";
import * as audit from "./audit.ts";
import { now } from "./clock.ts";
import { schoolSchema as t } from "./db/index.ts";

const a = t.nameAlias;
const tables = {
  person: t.person,
  section: t.section,
  studentGroup: t.studentGroup,
  staffGroup: t.staffGroup,
};
const targetOf = (row: typeof a.$inferSelect): NameTarget => {
  if (row.personId) return { kind: "person", id: row.personId };
  if (row.sectionId) return { kind: "section", id: row.sectionId };
  if (row.studentGroupId) return { kind: "studentGroup", id: row.studentGroupId };
  return { kind: "staffGroup", id: mustExist(row.staffGroupId ?? undefined) };
};

function targetColumn(target: NameTarget) {
  if (target.kind === "person") return eq(a.personId, target.id);
  if (target.kind === "section") return eq(a.sectionId, target.id);
  if (target.kind === "studentGroup") return eq(a.studentGroupId, target.id);
  return eq(a.staffGroupId, target.id);
}

// Naming someone else's record requires both the people-management ability and the
// right to work with that kind of record. A suggestion never bypasses this check.
function mayName({ viewer }: Viewing, target: NameTarget): boolean {
  if (target.kind === "person" && target.id === viewer.id) return true;
  if (!holds(viewer, "managePeople")) return false;
  switch (target.kind) {
    case "person":
      return true;
    case "section":
      return holds(viewer, "viewStudents", target.id);
    case "studentGroup":
      return holds(viewer, "manageGroups");
    case "staffGroup":
      return holds(viewer, "manageRoles");
    default:
      return false;
  }
}
function checkTarget(c: Viewing, target: NameTarget) {
  if (!mayName(c, target)) throw new ORPCError("FORBIDDEN");
}
const targets: Partial<Record<SchoolHit["kind"], NameTarget["kind"]>> = {
  student: "person",
  staff: "person",
  class: "section",
  group: "studentGroup",
  staffGroup: "staffGroup",
};
export function withNameTarget(c: Viewing, hit: SchoolHit): SchoolHit {
  const kind = targets[hit.kind];
  if (!kind) return hit;
  const target = nameTarget.parse({ kind, id: hit.id });
  return mayName(c, target) ? { ...hit, nameTarget: target } : hit;
}

export const names = authed.core.names.handler(async ({ context, input }) => {
  checkTarget(context, input);
  return context.db
    .select({ id: a.id, name: a.name, approved: sql<boolean>`${a.approvedAt} is not null` })
    .from(a)
    .where(and(targetColumn(input), isNull(a.revokedAt)))
    .orderBy(a.addedAt, a.id);
});

export const changeName = authed.core.changeName.handler(({ context, input }) =>
  audit.change(context.db, async (db) => {
    const actorId: PersonId = context.viewer.id;
    const at = now().toISOString();
    const { schoolId } = context;
    let target: NameTarget;
    let id: string;
    if (input.kind === "add" || input.kind === "suggest") {
      target = input.target;
      checkTarget(context, target);
      const table = tables[target.kind];
      const [row] = await db
        .select({ id: table.id })
        .from(table)
        .where(sql`${table.id} = ${target.id}`)
        .for("update");
      if (!row) throw new ORPCError("NOT_FOUND");
      const [existing] = await db
        .select({ id: a.id })
        .from(a)
        .where(
          and(
            targetColumn(target),
            isNull(a.revokedAt),
            sql`search_norm(${a.name})=search_norm(${input.name}::text)`,
          ),
        )
        .limit(1);
      if (existing) throw new ORPCError("CONFLICT");
      id = crypto.randomUUID();
      await db.insert(a).values({
        id,
        schoolId,
        name: input.name,
        script: /\p{Script=Arabic}/u.test(input.name) ? "Arabic" : "Latin",
        addedBy: actorId,
        addedAt: at,
        ...(input.kind === "add" && { approvedBy: actorId, approvedAt: at }),
        ...targetRef(target),
      });
    } else {
      id = input.id;
      const [row] = await db
        .select()
        .from(a)
        .where(and(eq(a.id, id), isNull(a.revokedAt)))
        .for("update");
      if (!row || (row.personId !== actorId && !holds(context.viewer, "managePeople")))
        throw new ORPCError("NOT_FOUND");
      target = targetOf(row);
      checkTarget(context, target);
      if (input.kind === "approve" && row.approvedAt) throw new ORPCError("CONFLICT");
      await db
        .update(a)
        .set(
          input.kind === "approve"
            ? { approvedBy: actorId, approvedAt: at }
            : { revokedBy: actorId, revokedAt: at },
        )
        .where(eq(a.id, id));
    }
    return {
      result: { id },
      audit: {
        schoolId,
        actorId,
        subjectId: id,
        action: "nickname.changed",
        change: input.kind,
        targetId: target.id,
        targetKind: target.kind,
      },
    };
  }),
);

function targetRef(target: NameTarget) {
  if (target.kind === "person") return { personId: target.id };
  if (target.kind === "section") return { sectionId: target.id };
  if (target.kind === "studentGroup") return { studentGroupId: target.id };
  return { staffGroupId: target.id };
}

// Staff projects (#31). Who may do what, and who may know of a project at all (issue 843),
// is access.ts's. Every change that touches positions holds one lock, so two moves at once can't
// leave a stage with a gap or a duplicate place.
import { ORPCError } from "@orpc/server";
import { applyMove, type PersonId, Project, type ProjectStage } from "@school-os/contract";
import { and, arrayOverlaps, asc, count, eq, inArray, lt, ne, or, sql } from "drizzle-orm";
import {
  type SignedIn,
  type Viewer,
  authed,
  can,
  knowsProject,
  mustExist,
  namedInGroups,
  present,
  withAccess,
} from "./access.ts";
import * as audit from "./audit.ts";
import { schoolNow } from "./clock.ts";
import { toPerson } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

import { recordMatch, rankedText, type SearchTerms } from "./search-query.ts";
const os = authed;
const p = t.project;
type Row = typeof p.$inferSelect;
type Placed = Pick<Row, "id" | "stage" | "position">;

const toProject = (row: Row) => Project.parse(present(row));

/** The project with this ID, or NOT_FOUND: one closed to this person answers as if it weren't there. */
async function openProject(tx: SchoolDb, viewer: Viewer, id: string) {
  await tx.select({ id: p.id }).from(p).where(eq(p.id, id)).for("update");
  // Asked after the lock, in its own statement: one that waited for the lock would still read who
  // could see the project before the change it waited for.
  const [row] = await tx
    .select()
    .from(p)
    .where(and(eq(p.id, id), knowsProject(viewer, p.id)));
  if (!row) throw new ORPCError("NOT_FOUND");
  return row;
}

/** A project as this person sees it: its place counts only the projects they see, so none shows as a gap. */
async function shownTo(tx: SchoolDb, viewer: Viewer, row: Row) {
  const [before] = await tx
    .select({ n: count() })
    .from(p)
    .where(and(eq(p.stage, row.stage), lt(p.position, row.position), knowsProject(viewer, p.id)));
  return toProject({ ...row, position: before?.n ?? 0 });
}

/** Holds the school's project board until the transaction ends, and reads it. */
async function lockedBoard(tx: SchoolDb) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('project-board'))`);
  return tx.select().from(p).orderBy(asc(p.position));
}

/** Writes the stages and places `after` gives, in two steps: the unique key is checked row by row. */
async function place(tx: SchoolDb, before: Row[], after: Placed[]) {
  const was = new Map(before.map((r) => [r.id, r]));
  const moved = after.filter((a) => {
    const b = was.get(a.id);
    return !b || b.stage !== a.stage || b.position !== a.position;
  });
  if (moved.length === 0) return;
  await tx
    .update(p)
    .set({ position: sql`${p.position} + 1000000` })
    .where(
      inArray(
        p.id,
        moved.map((m) => m.id),
      ),
    );
  for (const m of moved)
    // oxlint-disable-next-line no-await-in-loop -- a drag moves a few cards, each to its own position
    await tx.update(p).set({ stage: m.stage, position: m.position }).where(eq(p.id, m.id));
}

/**
 * The place on the whole board for a place this person chose among the projects they see: just before
 * the one they dropped it on, so a project closed to them doesn't shift the drop.
 */
async function boardPlace(
  tx: SchoolDb,
  viewer: Viewer,
  board: Row[],
  id: string,
  to: { stage: ProjectStage; position?: number | undefined },
) {
  if (to.position === undefined) return Infinity;
  const [next] = await tx
    .select({ id: p.id })
    .from(p)
    .where(and(eq(p.stage, to.stage), ne(p.id, id), knowsProject(viewer, p.id)))
    .orderBy(asc(p.position))
    .offset(to.position)
    .limit(1);
  const others = board.filter((x) => x.stage === to.stage && x.id !== id);
  return next ? others.findIndex((x) => x.id === next.id) : Infinity;
}

async function staffMember(db: SchoolDb, id: PersonId) {
  const [person] = await withAccess(
    db,
    await db.select().from(t.person).where(eq(t.person.id, id)),
  );
  if (!person || !can.ownProjects(person))
    throw new ORPCError("BAD_REQUEST", { message: "The owner must be staff." });
  return person;
}

const checkDate = (date: string | null | undefined) => {
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))
    throw new ORPCError("BAD_REQUEST", { message: "The due date must look like 2026-12-31." });
};

export const projects = {
  list: os.projects.list.handler(async ({ context }) => {
    const { db } = context;
    can.workOnProjects(context.viewer);
    const rows = await db
      .select()
      .from(p)
      .where(knowsProject(context.viewer, p.id))
      .orderBy(asc(p.stage), asc(p.position));
    const groups = await db.select({ members: t.staffGroup.members }).from(t.staffGroup);
    const people = await db
      .select()
      .from(t.person)
      .where(
        or(
          arrayOverlaps(t.person.roles, ["teacher", "admin"]),
          inArray(t.person.id, namedInGroups(groups)),
        ),
      );
    const staff = (await withAccess(db, people)).filter(can.ownProjects);
    // Staff read a project's moves and its deletion whenever they may read the project itself.
    const log = await audit.readProjectLog(db, context.viewer);
    return {
      // Places as this person sees them, as `shownTo` gives them one at a time.
      projects: rows.map((row, i) =>
        toProject({ ...row, position: i - rows.findIndex((r) => r.stage === row.stage) }),
      ),
      staff: staff.map(toPerson),
      log,
    };
  }),

  delete: os.projects.delete.handler(async ({ context, input }) => {
    const { db, viewer: me } = context;
    can.workOnProjects(me);
    return audit.change(db, async (tx) => {
      const board = await lockedBoard(tx);
      const project = await openProject(tx, me, input.id);
      can.deleteProject(me, project);
      await tx.delete(p).where(eq(p.id, project.id));
      await place(
        tx,
        board,
        applyMove(board, project.id, project.stage, Infinity).filter((x) => x.id !== project.id),
      );
      return {
        result: { ok: true },
        audit: {
          schoolId: project.schoolId,
          actorId: me.id,
          subjectId: project.id,
          action: "project.deleted",
          title: project.title,
          ...(project.visibility === "people" && {
            people: [project.ownerId, ...project.helperIds],
          }),
        },
      };
    });
  }),

  create: os.projects.create.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    can.workOnProjects(context.viewer);
    const owner = await staffMember(db, input.ownerId);
    checkDate(input.dueOn);
    const stage: ProjectStage = input.nextStep ? "doing" : "idea";
    const changedAt = await schoolNow(db);
    return db.transaction(async (tx) => {
      await lockedBoard(tx);
      const [inStage] = await tx.select({ n: count() }).from(p).where(eq(p.stage, stage));
      const [row] = await tx
        .insert(p)
        .values({
          id: `project-${crypto.randomUUID()}`,
          schoolId,
          title: input.title,
          description: input.description || null,
          stage,
          nextStep: input.nextStep || null,
          ownerId: owner.id,
          helperIds: [],
          dueOn: input.dueOn || null,
          links: [],
          comments: [],
          changedAt,
          labels: input.labels ?? [],
          visibility: input.visibility,
          position: inStage?.n ?? 0,
        })
        .returning();
      return shownTo(tx, context.viewer, mustExist(row));
    });
  }),

  update: os.projects.update.handler(async ({ context, input }) => {
    const { db, viewer: me } = context;
    can.workOnProjects(me);
    const changedAt = await schoolNow(db);
    return audit.change(db, async (tx) => {
      const project = await openProject(tx, me, input.id);
      can.editProject(me, project);
      if (input.ownerId) await staffMember(tx, input.ownerId);
      checkDate(input.dueOn);
      const [updated] = await tx
        .update(p)
        .set({
          title: input.title,
          ownerId: input.ownerId,
          labels: input.labels,
          visibility: input.visibility,
          ...(input.description !== undefined && { description: input.description || null }),
          ...(input.dueOn !== undefined && { dueOn: input.dueOn || null }),
          changedAt,
        })
        .where(eq(p.id, project.id))
        .returning();
      const row = mustExist(updated);
      return {
        result: await shownTo(tx, me, row),
        audit:
          row.visibility === project.visibility
            ? null
            : {
                schoolId: project.schoolId,
                actorId: me.id,
                subjectId: project.id,
                action: "project.visibility",
                title: row.title,
                from: project.visibility,
                to: row.visibility,
              },
      };
    });
  }),

  move: os.projects.move.handler(async ({ context, input }) => {
    const { db, viewer: me } = context;
    can.workOnProjects(me);
    const changedAt = await schoolNow(db);
    return audit.change(db, async (tx) => {
      const board = await lockedBoard(tx);
      const project = await openProject(tx, me, input.id);
      can.editProject(me, project);
      const nextStep = input.nextStep || project.nextStep;
      const waitingOn = input.waitingOn || project.waitingOn;
      if (input.stage === "doing" && !nextStep)
        throw new ORPCError("BAD_REQUEST", { message: "Add the next step." });
      if (input.stage === "waiting" && !waitingOn)
        throw new ORPCError("BAD_REQUEST", { message: "Say who or what you're waiting on." });
      const position = await boardPlace(tx, me, board, project.id, input);
      await place(tx, board, applyMove(board, project.id, input.stage, position));
      const [row] = await tx
        .update(p)
        .set({ nextStep, waitingOn: input.stage === "waiting" ? waitingOn : null, changedAt })
        .where(eq(p.id, project.id))
        .returning();
      return {
        result: await shownTo(tx, me, mustExist(row)),
        audit:
          project.stage === input.stage
            ? null
            : {
                schoolId: project.schoolId,
                actorId: me.id,
                subjectId: project.id,
                action: "project.moved",
                title: project.title,
                from: project.stage,
                to: input.stage,
              },
      };
    });
  }),

  comment: os.projects.comment.handler(async ({ context, input }) => {
    const { db, viewer: me } = context;
    // Any staff member can comment; editing stays with the owner and helpers.
    can.workOnProjects(me);
    const at = await schoolNow(db);
    const comment = { authorId: me.id, at, body: input.body };
    return db.transaction(async (tx) => {
      const { id } = await openProject(tx, me, input.id);
      const [row] = await tx
        .update(p)
        .set({ comments: sql`${p.comments} || ${JSON.stringify([comment])}::jsonb`, changedAt: at })
        .where(eq(p.id, id))
        .returning();
      return shownTo(tx, me, mustExist(row));
    });
  }),
};

export async function searchProjects(c: SignedIn, q: SearchTerms) {
  if (!can.ownProjects(c.viewer)) return [];
  const rows = await c.db
    .select()
    .from(p)
    .where(
      and(
        recordMatch(q, "project", p.id, p.title, p.description, p.nextStep, p.waitingOn),
        knowsProject(c.viewer, p.id),
      ),
    )
    .orderBy(asc(p.stage), asc(p.position));
  return rows.map((row) =>
    rankedText(
      q,
      {
        kind: "project",
        id: row.id,
        title: row.title,
        href: "/projects?open=" + encodeURIComponent(row.id),
      },
      [row.description, row.nextStep, row.waitingOn].filter(Boolean).join(" · "),
    ),
  );
}

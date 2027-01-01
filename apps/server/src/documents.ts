import { ORPCError } from "@orpc/server";
import {
  type PersonId,
  type SectionId,
  type SentSlip,
  type ReceivedSlip,
  TripDetails,
} from "@school-os/contract";
import { and, desc, eq, inArray } from "drizzle-orm";
import { authed, can, memberOn, mustExist, sectionIdsOf, type SignedIn } from "./access.ts";
import * as audit from "./audit.ts";
import { school } from "./clock.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { noticeText } from "./notice-text.ts";
import { guardianLinks } from "./notifications.ts";

type Slip = typeof t.tripSlip.$inferSelect;
const g = t.guardianship,
  r = t.tripReply,
  m = t.sectionMember,
  p = t.person;
const childFields = {
  id: p.id,
  givenName: p.givenName,
  familyName: p.familyName,
  arabicName: p.arabicName,
};
const currentStudent = (today: string) => and(eq(m.kind, "student"), memberOn(today));
const view = (s: Slip, today: string) => ({
  ...s.details,
  id: s.id,
  sectionId: s.sectionId,
  revision: s.revision,
  closed: s.details.answerBy < today,
});

/** Slips still waiting for answers first, then by trip date. */
const openFirst = <T extends { id: string; closed: boolean; date: string }>(slips: T[]) =>
  slips.toSorted(
    (a, b) =>
      Number(a.closed) - Number(b.closed) ||
      a.date.localeCompare(b.date) ||
      a.id.localeCompare(b.id),
  );

async function received({ db, today, viewer }: SignedIn): Promise<ReceivedSlip[]> {
  const rows = await db
    .selectDistinctOn([t.tripSlip.id, p.id], {
      slip: t.tripSlip,
      child: childFields,
      allow: r.allow,
      signature: r.signature,
    })
    .from(g)
    .innerJoin(p, eq(g.studentId, p.id))
    .innerJoin(m, eq(m.personId, p.id))
    .innerJoin(t.tripSlip, eq(m.sectionId, t.tripSlip.sectionId))
    .leftJoin(
      r,
      and(
        eq(r.slipId, t.tripSlip.id),
        eq(r.revision, t.tripSlip.revision),
        eq(r.childId, p.id),
        eq(r.guardianId, g.guardianId),
      ),
    )
    .where(and(eq(g.guardianId, viewer.id), currentStudent(today)))
    .orderBy(t.tripSlip.id, p.id, desc(r.id));
  return rows.map(({ slip, child, allow, signature }) => ({
    ...view(slip, today),
    child: { ...child, arabicName: child.arabicName ?? undefined },
    answer: allow === null || signature === null ? null : { allow, signature },
  }));
}

// Only current guardians count. Notice preferences affect delivery, never permission to sign.
async function families(db: SchoolDb, today: string, sectionIds: SectionId[]) {
  const students = await db
    .selectDistinct({ id: m.personId })
    .from(m)
    .where(and(inArray(m.sectionId, sectionIds), currentStudent(today)));
  return guardianLinks(
    db,
    students.map((s) => s.id),
  );
}
type Guardians = Awaited<ReturnType<typeof families>>;
/** A teacher is only a parent to these: the class's status would tell what the other guardian said. */
const childrenOf = (viewer: PersonId, links: Guardians) =>
  new Set(links.filter((l) => l.id === viewer).map((l) => l.studentId));
async function replies(db: SchoolDb, slips: Slip[]) {
  const rows = await db
    .selectDistinctOn([r.slipId, r.childId, r.guardianId], {
      slipId: r.slipId,
      childId: r.childId,
      guardianId: r.guardianId,
      allow: r.allow,
    })
    .from(r)
    .innerJoin(t.tripSlip, and(eq(t.tripSlip.id, r.slipId), eq(r.revision, t.tripSlip.revision)))
    .where(
      inArray(
        r.slipId,
        slips.map((s) => s.id),
      ),
    )
    .orderBy(r.slipId, r.childId, r.guardianId, desc(r.id));
  return rows;
}
function decisions(
  childId: PersonId,
  links: Guardians,
  answers: Awaited<ReturnType<typeof replies>>,
  requireAll: boolean,
): { status: Exclude<SentSlip["students"][number]["status"], "ownChild">; missing: Guardians } {
  const guardians = links.filter((l) => l.studentId === childId);
  const choices = new Map(
    answers.filter((a) => a.childId === childId).map((a) => [a.guardianId, a.allow]),
  );
  const yes = guardians.some((l) => choices.get(l.id) === true);
  const no = guardians.some((l) => choices.get(l.id) === false);
  const missing = guardians.filter((l) => !choices.has(l.id));
  const status = no
    ? yes
      ? "conflict"
      : "denied"
    : yes && (!requireAll || !missing.length)
      ? "allowed"
      : "pending";
  return { status, missing };
}

async function sent(
  { db, today, viewer }: SignedIn,
  ids: SectionId[],
  requireAll: boolean,
): Promise<SentSlip[]> {
  const slips = await db.select().from(t.tripSlip).where(inArray(t.tripSlip.sectionId, ids));
  if (!slips.length) return [];
  const roster = await db
    .select({ sectionId: m.sectionId, ...childFields })
    .from(m)
    .innerJoin(p, eq(p.id, m.personId))
    .where(and(inArray(m.sectionId, ids), currentStudent(today)))
    .orderBy(p.familyName, p.givenName, p.id);
  const links = await families(db, today, ids);
  const answers = await replies(db, slips);
  const own = childrenOf(viewer.id, links);
  return slips.map((s) => ({
    ...view(s, today),
    students: roster
      .filter((row) => row.sectionId === s.sectionId)
      .map(({ id, givenName, familyName, arabicName }) => ({
        student: { id, givenName, familyName, arabicName: arabicName ?? undefined },
        status: own.has(id)
          ? "ownChild"
          : decisions(
              id,
              links,
              answers.filter((a) => a.slipId === s.id),
              requireAll,
            ).status,
      })),
  }));
}

async function requestAnswers(context: SignedIn, s: Slip, reminder = false) {
  const { db, today } = context;
  const links = await families(db, today, [s.sectionId]);
  const answers = reminder ? await replies(db, [s]) : [];
  const { requireAllGuardians } = await school(db);
  const notified = new Map<PersonId, PersonId>();
  const own = childrenOf(context.viewer.id, links);
  // The teacher is told a number that their own child's slip never changes.
  const counted = new Set<PersonId>();
  for (const childId of new Set(links.map((l) => l.studentId))) {
    const { status, missing } = decisions(childId, links, answers, requireAllGuardians);
    if (status === "pending")
      for (const l of missing) {
        // Nor does their own notice come or stay away with the other guardian's answer.
        if (!l.receivesNotices || l.id === context.viewer.id) continue;
        notified.set(l.id, childId);
        if (!own.has(childId)) counted.add(l.id);
      }
  }
  const byChild = new Map<PersonId, PersonId[]>();
  for (const [guardian, child] of notified)
    byChild.set(child, [...(byChild.get(child) ?? []), guardian]);
  const notify = context.notify;
  if (notify)
    await Promise.all(
      [...byChild].map(([childId, entries]) =>
        notify({
          ...noticeText.tripSlip(s.details.answerBy),
          people: entries,
          path: `/documents#slip-${s.id}-${encodeURIComponent(childId)}`,
        }),
      ),
    );
  return { sent: counted.size };
}

function details(input: TripDetails, today: string) {
  if (input.answerBy < today || input.answerBy > input.date || input.leavesAt >= input.returnsAt)
    throw new ORPCError("BAD_REQUEST", { message: "Check the trip dates and times." });
  return TripDetails.parse(input);
}

async function managed(context: SignedIn, input: { id: string; revision: number }) {
  const [s] = await context.db.select().from(t.tripSlip).where(eq(t.tripSlip.id, input.id));
  if (!s) throw new ORPCError("NOT_FOUND");
  await can.sendSlip(context, s.sectionId);
  if (s.revision !== input.revision) throw new ORPCError("CONFLICT");
  return s;
}

const os = authed.documents;
export const documents = {
  list: os.list.handler(async ({ context }) => {
    const { db, viewer, today } = context;
    const { teacher, parent, principal } = can.documentAccess(viewer);
    const ids = teacher ? await sectionIdsOf(db, viewer.id, "teacher", today) : [];
    const requireAll = (await school(db)).requireAllGuardians;
    return {
      sections: ids.length
        ? await db
            .select({ id: t.section.id, name: t.section.courseName })
            .from(t.section)
            .where(inArray(t.section.id, ids))
            .orderBy(t.section.courseName)
        : [],
      sent: ids.length ? openFirst(await sent(context, ids, requireAll)) : [],
      received: parent ? openFirst(await received(context)) : [],
      requireAll,
      canSetRules: principal,
    };
  }),
  create: os.create.handler(async ({ context, input }) => {
    await can.sendSlip(context, input.sectionId);
    const { db, schoolId, viewer, today } = context;
    const slip = {
      id: input.newId,
      sectionId: input.sectionId,
      details: details(input, today),
    };
    const s = t.tripSlip;
    const [added] = await db
      .insert(s)
      .values({ ...slip, schoolId, authorId: viewer.id })
      .onConflictDoNothing()
      .returning();
    if (added) await requestAnswers(context, added);
    else {
      // Sent before: families were asked then. Changed words never pass for saved.
      const [first] = await db
        .select({ id: s.id })
        .from(s)
        .where(
          and(eq(s.id, slip.id), eq(s.sectionId, slip.sectionId), eq(s.details, slip.details)),
        );
      if (!first) throw new ORPCError("CONFLICT");
    }
    return { id: slip.id };
  }),
  revise: os.revise.handler(async ({ context, input }) => {
    const s = await managed(context, input);
    const [saved] = await context.db
      .update(t.tripSlip)
      .set({ revision: s.revision + 1, details: details(input, context.today) })
      .where(and(eq(t.tripSlip.id, s.id), eq(t.tripSlip.revision, s.revision)))
      .returning();
    if (!saved) throw new ORPCError("CONFLICT");
    await requestAnswers(context, saved);
    return { id: s.id };
  }),
  remind: os.remind.handler(async ({ context, input }) => {
    const s = await managed(context, input);
    if (s.details.answerBy < context.today) throw new ORPCError("CONFLICT");
    return requestAnswers(context, s, true);
  }),
  answer: os.answer.handler(async ({ context, input }) => {
    const { viewer, today, schoolId } = context;
    const { id, childId, revision, allow, signature } = input;
    await can.signSlip(context, childId);
    await context.db.transaction(async (tx) => {
      // Serialize retries and revisions so an old screen cannot sign a replacement slip.
      const [s] = await tx.select().from(t.tripSlip).where(eq(t.tripSlip.id, id)).for("update");
      if (!s) throw new ORPCError("NOT_FOUND");
      const [member] = await tx
        .select({ id: m.personId })
        .from(m)
        .where(and(eq(m.sectionId, s.sectionId), eq(m.personId, childId), currentStudent(today)));
      if (!member) throw new ORPCError("FORBIDDEN");
      if (s.revision !== revision || s.details.answerBy < today) throw new ORPCError("CONFLICT");
      const [last] = await tx
        .select({ allow: r.allow, signature: r.signature })
        .from(r)
        .where(
          and(
            eq(r.slipId, id),
            eq(r.revision, revision),
            eq(r.childId, childId),
            eq(r.guardianId, viewer.id),
          ),
        )
        .orderBy(desc(r.id))
        .limit(1);
      if (last?.allow === allow && last.signature === signature) return;
      await tx.insert(r).values({
        schoolId,
        slipId: id,
        revision,
        childId,
        guardianId: viewer.id,
        allow,
        signature,
        details: s.details,
      });
    });
    return { ok: true };
  }),
  setRules: os.setRules.handler(async ({ context, input }) => {
    const { viewer, db, schoolId } = context;
    can.setSlipRules(viewer);
    await audit.change(db, async (tx) => {
      const [before] = await tx
        .select({ requireAll: t.school.requireAllGuardians })
        .from(t.school)
        .where(eq(t.school.id, schoolId))
        .for("update");
      await tx
        .update(t.school)
        .set({ requireAllGuardians: input.requireAll })
        .where(eq(t.school.id, schoolId));
      return {
        result: null,
        audit: {
          schoolId,
          actorId: viewer.id,
          subjectId: schoolId,
          action: "tripRules.changed",
          before: mustExist(before),
          after: input,
        },
      };
    });
    return input;
  }),
};

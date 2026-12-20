// Staff links on the home page (issue 486): where to find a form, folder or outside tool. Staff see
// the links for all staff and for their own staff groups, until the link's last day; whoever may add
// links sees them all, so they can take one down. Pins are each person's own.
import { ORPCError } from "@orpc/server";
import { holds, StaffLink } from "@school-os/contract";
import { and, eq, gte, isNull, or } from "drizzle-orm";
import { authed, can, membersOf, present, type Viewing } from "./access.ts";
import { schoolNow } from "./clock.ts";
import { schoolSchema as t } from "./db/index.ts";

const os = authed;
const l = t.staffLink;
const pin = t.staffLinkPin;

/** The links this person sees today, with the school's groups. */
export async function visibleLinks({ db, viewer, today }: Viewing) {
  can.seeStaffLinks(viewer);
  const sharer = holds(viewer, "shareLinks");
  const groups = await db
    .select({ id: t.staffGroup.id, name: t.staffGroup.name, members: t.staffGroup.members })
    .from(t.staffGroup);
  const members = await membersOf(db, groups, [viewer]);
  const rows = await db
    .select()
    .from(l)
    .where(or(isNull(l.endsOn), gte(l.endsOn, today)));
  return {
    sharer,
    groups,
    rows: rows.filter(
      (r) => sharer || r.groupId === null || !!members.get(r.groupId)?.has(viewer.id),
    ),
  };
}

const toLink = (row: typeof l.$inferSelect, pinned: boolean) =>
  StaffLink.parse(present({ ...row, pinned }));

export const links = {
  list: os.links.list.handler(async ({ context }) => {
    const { sharer, groups, rows } = await visibleLinks(context);
    const pinned = new Set(
      (
        await context.db
          .select({ id: pin.linkId })
          .from(pin)
          .where(eq(pin.personId, context.viewer.id))
      ).map((p) => p.id),
    );
    return {
      links: rows
        .map((r) => toLink(r, pinned.has(r.id)))
        .sort(
          (a, b) =>
            Number(b.pinned) - Number(a.pinned) ||
            b.addedAt.localeCompare(a.addedAt) ||
            a.id.localeCompare(b.id),
        ),
      groups: sharer ? groups.map(({ id, name }) => ({ id, name })) : [],
    };
  }),

  create: os.links.create.handler(async ({ context, input }) => {
    const { db, schoolId, viewer } = context;
    can.shareLinks(viewer);
    // A link already past its last day would be added but never shown.
    if (input.endsOn && input.endsOn < context.today)
      throw new ORPCError("BAD_REQUEST", { message: "The last day has already passed." });
    if (input.groupId) {
      const [group] = await db
        .select({ id: t.staffGroup.id })
        .from(t.staffGroup)
        .where(eq(t.staffGroup.id, input.groupId));
      if (!group) throw new ORPCError("BAD_REQUEST", { message: "No such staff group." });
    }
    const [row] = await db
      .insert(l)
      .values({
        id: `link-${crypto.randomUUID()}`,
        schoolId,
        title: input.title,
        url: input.url,
        note: input.note || null,
        groupId: input.groupId ?? null,
        endsOn: input.endsOn ?? null,
        addedById: viewer.id,
        addedAt: await schoolNow(db),
      })
      .returning();
    if (!row) throw new ORPCError("INTERNAL_SERVER_ERROR");
    return toLink(row, false);
  }),

  delete: os.links.delete.handler(async ({ context, input }) => {
    can.shareLinks(context.viewer);
    const gone = await context.db.delete(l).where(eq(l.id, input.id)).returning({ id: l.id });
    if (gone.length === 0) throw new ORPCError("NOT_FOUND");
    return { ok: true };
  }),

  pin: os.links.pin.handler(async ({ context, input }) => {
    const { rows } = await visibleLinks(context);
    // A link the person doesn't see is one they can't know of.
    if (!rows.some((r) => r.id === input.id)) throw new ORPCError("NOT_FOUND");
    const { db, viewer } = context;
    if (input.pinned)
      await db.insert(pin).values({ linkId: input.id, personId: viewer.id }).onConflictDoNothing();
    else await db.delete(pin).where(and(eq(pin.linkId, input.id), eq(pin.personId, viewer.id)));
    return { ok: true };
  }),
};

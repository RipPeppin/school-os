// Announcements (loop 3 of the pilot, issue 131), served from PostgreSQL. The rules are
// docs/privacy.md's.
import { ORPCError } from "@orpc/server";
import {
  type AnnouncementAudience,
  type AnnouncementCard,
  type PersonId,
  canAnnounce,
  canChangeAnnouncement,
  canMarkUrgent,
  postedAs,
} from "@school-os/contract";
import { and, asc, desc, eq, inArray, or, sql } from "drizzle-orm";
import {
  type SignedIn,
  type Viewer,
  type StaffAudience,
  staffAudiencesOf,
  staffReached,
  withAccess,
  gradeStudents,
  mustExist,
  reachOf,
  authed,
} from "./access.ts";
import { schoolNow as stamp } from "./clock.ts";
import { peopleById, sectionsWhere } from "./core.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";

const os = authed;
/** The newest announcements a list returns. */
const ANNOUNCEMENT_LIMIT = 200;

const isStaffAudience = (a: AnnouncementAudience): a is StaffAudience =>
  a.scope === "staff" || a.scope === "staffGroup";

/** IDs of the students a family audience reaches; none for a staff audience. */
async function audienceStudents(db: SchoolDb, a: AnnouncementAudience, today: string) {
  if (isStaffAudience(a)) return [];
  if (a.scope === "section") {
    const [section] = await sectionsWhere(db, [a.sectionId], today);
    return section?.studentIds ?? [];
  }
  return gradeStudents(db, a.scope === "grade" ? a.gradeLevel : undefined);
}

async function postable(
  db: SchoolDb,
  person: Viewer,
  audience: AnnouncementAudience,
  today: string,
) {
  const section =
    audience.scope === "section"
      ? (await sectionsWhere(db, [audience.sectionId], today))[0]
      : undefined;
  if (audience.scope === "section" && !section) throw new ORPCError("FORBIDDEN");
  if (!canAnnounce(person, audience, section)) throw new ORPCError("FORBIDDEN");
  if (audience.scope === "staffGroup") {
    const [group] = await db
      .select({ id: t.staffGroup.id })
      .from(t.staffGroup)
      .where(eq(t.staffGroup.id, audience.groupId));
    if (!group) throw new ORPCError("NOT_FOUND");
  }
}

async function changeable(context: SignedIn, id: string) {
  const actor = context.viewer;
  const [row] = await context.db.select().from(t.announcement).where(eq(t.announcement.id, id));
  if (!row) throw new ORPCError("NOT_FOUND");
  if (!canChangeAnnouncement(actor, row)) throw new ORPCError("FORBIDDEN");
  return { actor, row };
}

async function cards(db: SchoolDb, rows: (typeof t.announcement.$inferSelect)[]) {
  const found = await peopleById(db, [...new Set(rows.map((r) => r.authorId))]);
  const authors = new Map((await withAccess(db, [...found.values()])).map((p) => [p.id, p]));
  const sectionIds = rows.flatMap((r) =>
    r.audience.scope === "section" ? [r.audience.sectionId] : [],
  );
  const sections = sectionIds.length
    ? await db.select().from(t.section).where(inArray(t.section.id, sectionIds))
    : [];
  const groupIds = rows.flatMap((r) =>
    r.audience.scope === "staffGroup" ? [r.audience.groupId] : [],
  );
  const groups = groupIds.length
    ? await db
        .select({ id: t.staffGroup.id, name: t.staffGroup.name })
        .from(t.staffGroup)
        .where(inArray(t.staffGroup.id, groupIds))
    : [];
  return rows.map(({ editedAt, ...a }): AnnouncementCard => {
    const author = mustExist(authors.get(a.authorId));
    const signedAs = postedAs(author, a.audience);
    const sectionId = a.audience.scope === "section" ? a.audience.sectionId : undefined;
    const courseName = sections.find((s) => s.id === sectionId)?.courseName;
    const groupId = a.audience.scope === "staffGroup" ? a.audience.groupId : undefined;
    const groupName = groups.find((g) => g.id === groupId)?.name;
    return {
      ...a,
      ...(editedAt && { editedAt }),
      author: {
        givenName: author.givenName,
        familyName: author.familyName,
        ...(author.arabicName && { arabicName: author.arabicName }),
      },
      ...(signedAs && { postedAs: signedAs }),
      ...(courseName && { courseName }),
      ...(groupName && { groupName }),
    };
  });
}

/** Announcements the viewer, or one of their students, receives, newest first. */
export async function announcementsFor(
  context: SignedIn,
  input: { studentId?: PersonId | undefined },
) {
  const { db } = context;
  const reach = await reachOf(context, input.studentId);
  // Staff notices are the person's own: never in what they see for a student.
  const staff = input.studentId
    ? { staff: false, groupIds: [] }
    : await staffAudiencesOf(db, context.viewer);
  const a = t.announcement.audience;
  // The same rule as audienceIncludes, in SQL, so the database returns only what this person gets.
  const reaches = reach.everything
    ? undefined
    : or(
        staff.staff ? sql`${a}->>'scope' = 'staff'` : undefined,
        and(sql`${a}->>'scope' = 'staffGroup'`, inArray(sql`${a}->>'groupId'`, staff.groupIds)),
        sql`${a}->>'scope' = 'school'`,
        and(
          sql`${a}->>'scope' = 'grade'`,
          inArray(sql`(${a}->>'gradeLevel')::int`, [
            ...new Set(reach.students.flatMap((s) => s.gradeLevel ?? [])),
          ]),
        ),
        and(
          sql`${a}->>'scope' = 'section'`,
          inArray(sql`${a}->>'sectionId'`, [...reach.sectionIds]),
        ),
      );
  const rows = await db
    .select()
    .from(t.announcement)
    .where(reaches)
    .orderBy(desc(t.announcement.publishedAt), desc(t.announcement.id))
    // shortcut: older announcements can't be reached; add paging when a school needs them.
    .limit(ANNOUNCEMENT_LIMIT);
  return cards(db, rows);
}

export const announcements = {
  staffGroups: os.announcements.staffGroups.handler(async ({ context }) => {
    if (!canAnnounce(context.viewer, { scope: "staff" })) throw new ORPCError("FORBIDDEN");
    return context.db
      .select({ id: t.staffGroup.id, name: t.staffGroup.name })
      .from(t.staffGroup)
      .orderBy(asc(t.staffGroup.name));
  }),
  list: os.announcements.list.handler(({ context, input }) => announcementsFor(context, input)),
  reach: os.announcements.reach.handler(async ({ context, input }) => {
    const { db } = context;
    await postable(db, context.viewer, input.audience, context.today);
    if (isStaffAudience(input.audience))
      return { families: 0, staff: (await staffReached(db, input.audience)).length };
    const students = await audienceStudents(db, input.audience, context.today);
    if (students.length === 0) return { families: 0, staff: 0 };
    const rows = await db
      .selectDistinct({ id: t.familyMember.familyId })
      .from(t.familyMember)
      .where(and(eq(t.familyMember.kind, "student"), inArray(t.familyMember.personId, students)));
    return { families: rows.length, staff: 0 };
  }),
  create: os.announcements.create.handler(async ({ context, input }) => {
    const { db, schoolId } = context;
    const author = context.viewer;
    await postable(db, author, input.audience, context.today);
    if (input.urgent && !canMarkUrgent(author)) throw new ORPCError("FORBIDDEN");
    const [row] = await db
      .insert(t.announcement)
      .values({
        id: `announcement-${crypto.randomUUID()}`,
        schoolId,
        authorId: author.id,
        audience: input.audience,
        title: input.title,
        body: input.body,
        publishedAt: await stamp(db),
        urgent: input.urgent,
      })
      .returning();
    // Families by inbox and email, students in their inbox; staff notices to those staff only.
    const students = await audienceStudents(db, input.audience, context.today);
    await context.notify?.({
      title: input.title,
      body: input.body,
      people: isStaffAudience(input.audience) ? await staffReached(db, input.audience) : students,
      guardiansOf: students,
    });
    return mustExist((await cards(db, [mustExist(row)]))[0]);
  }),
  update: os.announcements.update.handler(async ({ context, input }) => {
    const { actor, row } = await changeable(context, input.id);
    if (input.urgent && !row.urgent && !canMarkUrgent(actor)) throw new ORPCError("FORBIDDEN");
    const [updated] = await context.db
      .update(t.announcement)
      .set({
        title: input.title,
        body: input.body,
        urgent: input.urgent,
        editedAt: await stamp(context.db),
      })
      .where(eq(t.announcement.id, row.id))
      .returning();
    return mustExist((await cards(context.db, [mustExist(updated)]))[0]);
  }),
  delete: os.announcements.delete.handler(async ({ context, input }) => {
    const { row } = await changeable(context, input.id);
    await context.db.delete(t.announcement).where(eq(t.announcement.id, row.id));
    return { ok: true };
  }),
};

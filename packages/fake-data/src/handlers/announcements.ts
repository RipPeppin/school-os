import { ORPCError } from "@orpc/server";
import {
  audienceIncludes,
  type Announcement,
  type AnnouncementCard,
  type Audience,
  canAnnounce,
  canChangeAnnouncement,
  canMarkUrgent,
  type Person as NewPerson,
  postedAs,
} from "@school-os/contract";
import { type FakeContext, type Helpers } from "./helpers.ts";

export function announcementsHandlers(h: Helpers) {
  const { db, os, viewer, stamp, personById, reach } = h;
  const sectionIdOf = (audience: Audience) =>
    audience.scope === "section" ? audience.sectionId : undefined;
  /** The viewer, if they may post to this audience (canAnnounce). */
  const postableAudience = (context: FakeContext, audience: Audience) => {
    const person = viewer(context);
    const section = db.sections.find((s) => s.id === sectionIdOf(audience));
    if (audience.scope === "section" && !section) throw new ORPCError("FORBIDDEN");
    if (!canAnnounce(person, audience, section)) throw new ORPCError("FORBIDDEN");
    return person;
  };
  const changeableAnnouncement = (context: FakeContext, id: string) => {
    const actor = viewer(context);
    const announcement = db.announcements.find((a) => a.id === id);
    if (!announcement) throw new ORPCError("NOT_FOUND");
    if (!canChangeAnnouncement(actor, announcement)) throw new ORPCError("FORBIDDEN");
    return { actor, announcement };
  };
  /** Who sent it, as readers see it: the office by role on school and grade notices. */
  const announcementCard = (a: Announcement): AnnouncementCard => {
    const author = personById(a.authorId);
    const signedAs = postedAs(author, a.audience);
    return {
      ...a,
      author: {
        givenName: author.givenName,
        familyName: author.familyName,
        arabicName: author.arabicName,
      },
      postedAs: signedAs,
      courseName: db.sections.find((s) => s.id === sectionIdOf(a.audience))?.courseName,
    };
  };
  return {
    list: os.announcements.list.handler(({ context, input }) => {
      const { students, sectionIds, everything } = reach(context, input.studentId);
      return db.announcements
        .filter((a) => everything || audienceIncludes(a.audience, { students, sectionIds }))
        .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
        .map(announcementCard);
    }),
    reach: os.announcements.reach.handler(({ context, input }) => {
      postableAudience(context, input.audience);
      const inAudience = (s: NewPerson) =>
        input.audience.scope === "school" ||
        (input.audience.scope === "grade"
          ? s.gradeLevel === input.audience.gradeLevel
          : db.sections.some(
              (x) => x.id === sectionIdOf(input.audience) && x.studentIds.includes(s.id),
            ));
      const families = db.families.filter((f) =>
        f.studentIds.some((id) => inAudience(personById(id))),
      );
      return { families: families.length };
    }),
    create: os.announcements.create.handler(({ context, input }) => {
      const author = postableAudience(context, input.audience);
      if (input.urgent && !canMarkUrgent(author)) throw new ORPCError("FORBIDDEN");
      const announcement: Announcement = {
        id: `announcement-${db.announcements.length + 1}-${Date.now().toString(36)}`,
        schoolId: db.school.id,
        authorId: author.id,
        audience: input.audience,
        title: input.title,
        body: input.body,
        publishedAt: stamp(),
        urgent: input.urgent,
      };
      db.announcements.push(announcement);
      return announcementCard(announcement);
    }),
    update: os.announcements.update.handler(({ context, input }) => {
      const { actor, announcement } = changeableAnnouncement(context, input.id);
      if (input.urgent && !announcement.urgent && !canMarkUrgent(actor))
        throw new ORPCError("FORBIDDEN");
      Object.assign(announcement, {
        title: input.title,
        body: input.body,
        urgent: input.urgent,
        editedAt: stamp(),
      });
      return announcementCard(announcement);
    }),
    delete: os.announcements.delete.handler(({ context, input }) => {
      const { announcement } = changeableAnnouncement(context, input.id);
      db.announcements = db.announcements.filter((a) => a !== announcement);
      return { ok: true };
    }),
  };
}

import * as z from "zod";
import { ByStudent, api, id } from "../procedure.ts";
import { IsoDateTime, SchoolScoped } from "../record.ts";
import { Audience, Person, PersonId } from "../schemas.ts";

export const Announcement = SchoolScoped.extend({
  authorId: PersonId,
  audience: Audience,
  title: z.string(),
  body: z.string(),
  publishedAt: IsoDateTime,
  /** Set when the author changed it after posting, so readers know the text moved. */
  editedAt: IsoDateTime.optional(),
  urgent: z.boolean(),
});

/** An announcement as readers see it: who sent it, and which class for a class notice. */
export const AnnouncementCard = Announcement.extend({
  author: Person.pick({ givenName: true, familyName: true, arabicName: true }),
  /** A school or grade notice from the principal or office shows this role instead of a name. */
  postedAs: z.enum(["principal", "office"]).optional(),
  courseName: z.string().optional(),
});

export type Announcement = z.infer<typeof Announcement>;
export type AnnouncementCard = z.infer<typeof AnnouncementCard>;

const AnnouncementInput = z.object({
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(5000),
  urgent: z.boolean().default(false),
});

export const announcementsProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/announcements",
      summary:
        "Announcements the signed-in person, or one of their students, receives, newest first",
    })
    .errors({ FORBIDDEN: {} })
    .input(ByStudent.partial())
    .output(z.array(AnnouncementCard)),
  /** How many families a post would reach, shown beside Post before it goes out. */
  reach: api
    .route({
      method: "POST",
      path: "/announcements/reach",
      summary: "How many families an announcement to this audience reaches. Changes nothing",
    })
    .errors({ FORBIDDEN: {} })
    .input(z.object({ audience: Audience }))
    .output(z.object({ families: z.number().int() })),
  /** A teacher posts to their own class; the principal and office to a grade or the school (canAnnounce). */
  create: api
    .route({ method: "POST", path: "/announcements", summary: "Post an announcement" })
    .errors({ FORBIDDEN: {} })
    .input(AnnouncementInput.extend({ audience: Audience }))
    .output(AnnouncementCard),
  /** The author changes the text; the audience stays. */
  update: api
    .route({ method: "PATCH", path: "/announcements/{id}", summary: "Edit an announcement" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(AnnouncementInput.extend({ id }))
    .output(AnnouncementCard),
  /** The author, or the principal, takes a notice down. */
  delete: api
    .route({ method: "DELETE", path: "/announcements/{id}", summary: "Delete an announcement" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id }))
    .output(z.object({ ok: z.boolean() })),
};

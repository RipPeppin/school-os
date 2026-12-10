import * as z from "zod";
import { ByStudent, api, id } from "../procedure.ts";
import { AnnouncementCard, Audience } from "../schemas.ts";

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

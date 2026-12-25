import * as z from "zod";
import { api, id } from "../procedure.ts";
import { IsoDate, IsoDateTime, SchoolScoped } from "../record.ts";
import { PersonId } from "../schemas.ts";

/**
 * A link to a form, folder or outside tool on the staff home page (issue 486). Only the address:
 * the file stays where it is.
 */
export const StaffLink = SchoolScoped.extend({
  title: z.string(),
  url: z.url({ protocol: /^https?$/ }),
  note: z.string().optional(),
  /** One of the school's staff groups; absent means all staff. */
  groupId: z.string().optional(),
  /** The last day it shows. */
  endsOn: IsoDate.optional(),
  addedById: PersonId,
  addedAt: IsoDateTime,
  /** The viewer pinned it for themself. */
  pinned: z.boolean(),
});
export type StaffLink = z.infer<typeof StaffLink>;

/** A new link, as the office writes it. Screens check the address with it before sending. */
export const StaffLinkInput = z.object({
  title: z.string().trim().min(1).max(120),
  url: z.url({ protocol: /^https?$/ }).max(2000),
  note: z.string().trim().max(200).optional(),
  groupId: z.string().optional(),
  endsOn: z.iso.date().optional(),
});

export const linksProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/links",
      summary:
        "Staff links the signed-in person sees, pinned first, then newest. Who may add links also gets every link and the staff groups to send one to",
    })
    .errors({ FORBIDDEN: {} })
    .output(
      z.object({
        links: z.array(StaffLink),
        /** The staff groups a link can go to; empty for people who can't add links. */
        groups: z.array(z.object({ id: z.string(), name: z.string() })),
      }),
    ),
  create: api
    .route({ method: "POST", path: "/links", summary: "Add a staff link" })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: {} })
    .input(StaffLinkInput)
    .output(StaffLink),
  delete: api
    .route({ method: "DELETE", path: "/links/{id}", summary: "Remove a staff link" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id }))
    .output(z.object({ ok: z.boolean() })),
  /** Pinning is the viewer's own: it moves the link to the top for them only. */
  pin: api
    .route({
      method: "PUT",
      path: "/links/{id}/pin",
      summary: "Pin or unpin a staff link for yourself",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id, pinned: z.boolean() }))
    .output(z.object({ ok: z.boolean() })),
};

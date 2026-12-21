import * as z from "zod";
import { postRead } from "../procedure.ts";

export const exportsProcedures = {
  oneRoster: postRead
    .route({
      method: "POST",
      path: "/exports/oneroster",
      summary:
        "A bulk OneRoster 1.2 CSV export (file name to contents). Principal only; it sends data outside the school",
    })
    .errors({ FORBIDDEN: {} })
    .input(z.object({ email: z.boolean(), parents: z.boolean() }))
    .output(z.record(z.string(), z.string())),
  full: postRead
    .route({
      method: "POST",
      path: "/exports/full",
      summary:
        "Every school record, one JSON file per kind (file name to contents), so the school can leave at any time. Principal only; sign-in secrets and uploaded files are left out. Private messages, and the reasons given for opening them, are left out unless a reason for including them is given, which the audit log records",
    })
    .errors({ FORBIDDEN: {} })
    .input(
      z
        .object({
          /** Include private message threads; the reason goes in the audit log (docs/privacy.md, Messages). */
          messagesReason: z.string().trim().min(3).max(500).optional(),
        })
        .optional(),
    )
    .output(z.record(z.string(), z.string())),
};

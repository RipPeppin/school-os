import * as z from "zod";
import { api } from "../procedure.ts";

export const exportsProcedures = {
  oneRoster: api
    .route({
      method: "POST",
      path: "/exports/oneroster",
      summary:
        "A bulk OneRoster 1.2 CSV export (file name to contents). Principal only; it sends data outside the school",
    })
    .errors({ FORBIDDEN: {} })
    .input(z.object({ email: z.boolean(), parents: z.boolean() }))
    .output(z.record(z.string(), z.string())),
  full: api
    .route({
      method: "POST",
      path: "/exports/full",
      summary:
        "Every school record, one JSON file per kind (file name to contents), so the school can leave at any time. Principal only; sign-in secrets, private messages and uploaded files are left out",
    })
    .errors({ FORBIDDEN: {} })
    .output(z.record(z.string(), z.string())),
};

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
};

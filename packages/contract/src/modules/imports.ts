import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";

const ImportInput = z.object({ csv: z.string().max(2_000_000) });
const Contact = z.string().optional();
export const ImportPreview = z.object({
  rows: z.array(
    z.object({
      line: z.number(),
      student: z.object({ givenName: z.string(), familyName: z.string(), gradeLevel: z.number() }),
      guardian: z.object({
        givenName: z.string(),
        familyName: z.string(),
        email: Contact,
        phone: Contact,
      }),
    }),
  ),
  problems: z.array(
    z.object({
      line: z.number(),
      level: z.enum(["error", "warning"]),
      code: z.string(),
      detail: z.string().optional(),
    }),
  ),
  families: z.array(
    z.object({ key: z.string(), rowLines: z.array(z.number()), matchedBy: z.array(z.string()) }),
  ),
  uncertain: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(["sameSurnameNoContact", "sharedPhoneDifferentSurnames", "possibleDuplicate"]),
      lines: z.array(z.number()),
      familyKeys: z.array(z.string()),
      detail: z.string(),
    }),
  ),
});
export const ImportReport = z.object({
  studentsAdded: z.number(),
  guardiansAdded: z.number(),
  familiesAdded: z.number(),
  rowsSkipped: z.array(z.number()),
});
export type ImportPreview = z.infer<typeof ImportPreview>;
export type ImportReport = z.infer<typeof ImportReport>;

export const importsProcedures = {
  preview: api
    .route({
      method: "POST",
      path: "/imports/preview",
      summary: "Read a students-and-families CSV and propose families. Changes nothing",
    })
    .errors({ FORBIDDEN: {} })
    .input(ImportInput)
    .output(ImportPreview),
  commit: api
    .route({
      method: "POST",
      path: "/imports",
      summary:
        "Add the students and families. Refuses while any uncertain case has no decision. Sends no messages",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(
      ImportInput.extend({
        decisions: z.record(z.string(), z.enum(["join", "separate", "skip", "add"])),
      }),
    )
    .output(ImportReport),
};

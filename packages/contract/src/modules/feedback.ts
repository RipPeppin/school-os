import * as z from "zod";
import { api } from "../procedure.ts";
import { IsoDateTime, SchoolScoped } from "../record.ts";
import { PersonId } from "../schemas.ts";

/** A note from the feedback button on every screen until beta ends (issue 132): who sent it and from which page. */
export const Feedback = SchoolScoped.extend({
  at: IsoDateTime,
  personId: PersonId,
  personName: z.string(),
  page: z.string().max(500),
  note: z.string().min(1).max(5000),
});
export type Feedback = z.infer<typeof Feedback>;

export const feedbackProcedures = {
  send: api
    .route({
      method: "POST",
      path: "/feedback",
      summary: "Save a note from the feedback button with the page it came from. Anyone signed in",
    })
    .input(Feedback.pick({ page: true, note: true }))
    .output(z.object({ id: z.string() })),
  list: api
    .route({
      method: "POST",
      path: "/feedback/list",
      summary: "Every feedback note, newest first. Principal only, for triage",
    })
    .errors({ FORBIDDEN: {} })
    .output(z.array(Feedback)),
};

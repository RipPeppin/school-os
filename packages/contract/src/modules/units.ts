import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api, id } from "../procedure.ts";
import { SectionId } from "../schemas.ts";
import { ShownUnit, Unit, UnitDraft } from "../units.ts";

export const unitsProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/sections/{sectionId}/units",
      summary:
        "A class's units in order. Its staff see hidden units too; its students and their parents see the rest",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ sectionId: SectionId }))
    .output(z.array(ShownUnit)),
  save: api
    .route({
      method: "POST",
      path: "/sections/{sectionId}/units",
      summary: "Create or edit a unit in a class the teacher teaches. A new unit goes last",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(UnitDraft)
    .output(Unit),
  move: api
    .route({
      method: "POST",
      path: "/units/{id}/move",
      summary: "Move a unit up or down one place",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id, direction: z.enum(["up", "down"]) }))
    .output(z.object({ ok: z.boolean() })),
  delete: api
    .route({ method: "DELETE", path: "/units/{id}", summary: "Delete a unit" })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {} })
    .input(z.object({ id }))
    .output(z.object({ ok: z.boolean() })),
};

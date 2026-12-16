import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { IsoDateTime, SchoolScoped } from "../record.ts";
import { PersonId } from "../schemas.ts";

/**
 * The kinds every school starts with (issue 485). Screens translate these keys; a kind the school adds is
 * shown as it was typed.
 */
export const STARTER_DRILL_KINDS = ["fire", "lockdown", "weather", "training"] as const;

export const DrillKind = z.string().trim().min(1).max(60);

/** One safety drill or staff training the school held (issue 485). */
export const Drill = SchoolScoped.extend({
  kind: DrillKind,
  heldOn: z.iso.date(),
  /** When it started, school-local "HH:MM". */
  startsAt: z.iso.time({ precision: -1 }),
  /** Who ran it: a staff member or an outside trainer, as typed. */
  ledBy: z.string().trim().min(1).max(120),
  minutes: z.number().int().min(1).max(600),
  notes: z.string().trim().max(2000),
  recordedById: PersonId,
  recordedAt: IsoDateTime,
});
export type Drill = z.infer<typeof Drill>;

export const NewDrill = Drill.pick({
  kind: true,
  heldOn: true,
  startsAt: true,
  ledBy: true,
  minutes: true,
  notes: true,
});
export type NewDrill = z.infer<typeof NewDrill>;

/** The drills and training log (issue 485). Staff whose role allows `recordDrills`. */
export const drillsProcedures = {
  list: api
    .route({
      method: "GET",
      path: "/drills",
      summary: "The school's drill kinds, and its drills and training, newest first",
    })
    .errors({ FORBIDDEN: {} })
    .output(z.object({ kinds: z.array(DrillKind), drills: z.array(Drill) })),
  record: api
    .route({
      method: "POST",
      path: "/drills",
      summary: "Record a drill or training; a kind the school doesn't have yet joins its list",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST })
    .input(NewDrill)
    .output(Drill),
};

/** The first day of the school year holding `today`: 1 August, as `gradeWindow` counts it. */
export const schoolYearStart = (today: string) =>
  `${Number(today.slice(0, 4)) - (today.slice(5) < "08-01" ? 1 : 0)}-08-01`;

import * as z from "zod";
import { apiErrors } from "../errors.ts";
import { api } from "../procedure.ts";
import { Id } from "../record.ts";
import { PersonId } from "../schemas.ts";

/** Who a school lets order lunch (issue 487); the school decides, families and staff by default. */
export const LunchOrderer = z.enum(["families", "staff"]);
export const LunchSettings = z.object({ orderers: z.array(LunchOrderer) });

/** School-local wall time to the minute, "2026-12-11T12:00", as a time field gives it. */
const WallTime = z.iso.datetime({ local: true, precision: -1 });

/** One meal on one day of a week's menu. Prices are in cents. */
export const LunchOption = z.object({
  id: Id,
  date: z.iso.date(),
  name: z.string().trim().min(1).max(80),
  /** Who makes it, so the office knows what to order from whom; a school can use several. */
  caterer: z.string().trim().max(80),
  priceCents: z.number().int().min(0).max(100_000),
});

/** A week's menu: seven days from `startsOn`, closing for orders at `deadline`. */
export const LunchWeek = z.object({
  startsOn: z.iso.date(),
  deadline: WallTime,
  /** The office reopened ordering until this time for people who forgot. */
  reopenUntil: WallTime.optional(),
  options: z.array(LunchOption),
  /** Orders can be placed or changed now. */
  open: z.boolean(),
  /** Only for people who manage lunch. Saving takes the one opened; `""` for a week not there yet. */
  version: z.string().optional(),
});

export const SaveLunchWeek = LunchWeek.omit({ open: true, options: true }).extend({
  /** Options without an `id` are new. Leaving one out removes it, unless someone ordered it. */
  options: z.array(LunchOption.partial({ id: true })).max(100),
});

/** One person's lunch on one day. */
export const LunchOrder = z.object({ personId: PersonId, date: z.iso.date(), optionId: Id });

/** Someone the viewer orders for: themself as staff, or their child. */
export const LunchEater = z.object({
  personId: PersonId,
  name: z.string(),
  /** A child who is leaving: no lunch is ordered after this day. */
  lastDay: z.iso.date().optional(),
});

/** An order with who it's for, for the office's totals and hand-out lists. */
export const LunchListRow = LunchOrder.extend({
  name: z.string(),
  /** The meal and its caterer as saved now, so a list never leans on an older menu copy. */
  meal: z.string(),
  caterer: z.string(),
  /** The school's Arabic spelling, when it has one (ADR 0011). */
  arabicName: z.string().optional(),
  /** Absent for staff. */
  gradeLevel: z.number().int().optional(),
});

export type LunchOrderer = z.infer<typeof LunchOrderer>;
export type LunchSettings = z.infer<typeof LunchSettings>;
export type LunchOption = z.infer<typeof LunchOption>;
export type LunchWeek = z.infer<typeof LunchWeek>;
export type SaveLunchWeek = z.infer<typeof SaveLunchWeek>;
export type LunchOrder = z.infer<typeof LunchOrder>;
export type LunchEater = z.infer<typeof LunchEater>;
export type LunchListRow = z.infer<typeof LunchListRow>;

export const lunchProcedures = {
  menus: api
    .route({
      method: "GET",
      path: "/lunch",
      summary:
        "Menus for weeks that haven't ended, who the viewer may order for, and their orders in those weeks",
    })
    .output(
      z.object({
        weeks: z.array(LunchWeek),
        orderFor: z.array(LunchEater),
        orders: z.array(LunchOrder),
      }),
    ),
  order: api
    .route({
      method: "PUT",
      path: "/lunch/orders",
      summary:
        "Order one option for one person and day, or clear it with null. Only for themself as staff or their own child, while the week is open (CONFLICT once closed)",
    })
    .errors({ FORBIDDEN: {}, NOT_FOUND: {}, CONFLICT: {} })
    .input(z.object({ personId: PersonId, date: z.iso.date(), optionId: Id.nullable() }))
    .output(z.object({ ok: z.boolean() })),
  saveWeek: api
    .route({
      method: "PUT",
      path: "/lunch/weeks",
      summary:
        "Add or change a week's menu, deadline and late-order time. People who manage lunch only; CONFLICT when it overlaps another week or removes an option someone ordered. With `version`, a save over newer changes is refused (recordChanged)",
    })
    .errors({ FORBIDDEN: {}, BAD_REQUEST: apiErrors.BAD_REQUEST, CONFLICT: {} })
    .input(SaveLunchWeek)
    .output(LunchWeek),
  list: api
    .route({
      method: "GET",
      path: "/lunch/weeks/{startsOn}/orders",
      summary: "Every order in a week, with names and grades. People who manage lunch only",
    })
    .errors({ FORBIDDEN: {} })
    .input(z.object({ startsOn: z.iso.date() }))
    .output(z.array(LunchListRow)),
  settings: api
    .route({ method: "GET", path: "/lunch/settings", summary: "Who may order lunch" })
    .errors({ FORBIDDEN: {} })
    .output(LunchSettings),
  saveSettings: api
    .route({
      method: "PUT",
      path: "/lunch/settings",
      summary: "Choose who may order lunch. People who manage lunch only",
    })
    .errors({ FORBIDDEN: {} })
    .input(LunchSettings)
    .output(LunchSettings),
};

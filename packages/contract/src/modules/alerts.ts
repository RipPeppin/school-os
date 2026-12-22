import * as z from "zod";
import { api } from "../procedure.ts";
import { Id, IsoDateTime, SchoolScoped } from "../record.ts";
import { PersonId } from "../schemas.ts";
import { AlertTo } from "./announcements.ts";

export const AlertTemplate = z.enum([
  "closure",
  "lockdown",
  "weather",
  "earlyDismissal",
  "allClear",
  "custom",
]);

/** An emergency text to every family, and what happened to it (#23). */
export const Alert = SchoolScoped.extend({
  senderId: PersonId,
  template: AlertTemplate,
  message: z.string(),
  sentAt: IsoDateTime,
  /** A test goes only to the sender's own phone. */
  test: z.boolean(),
  segments: z.number().int(),
  report: z.object({
    sent: z.number().int(),
    delivered: z.number().int(),
    failed: z.number().int(),
    optedOut: z.number().int(),
    noMobile: z.number().int(),
    /** Who the notice in the app is for (issue 734). Unset on a test and on older alerts. */
    inApp: AlertTo.optional(),
    /** The notice couldn't be posted, so nobody sees the alert in the app. */
    noticeFailed: z.literal(true).optional(),
    /** Only on the answer to `send`: this record couldn't be saved, so the answer is its only copy. */
    recordFailed: z.literal(true).optional(),
    /** Families none of whose phones got the text, so the office can call them. */
    notReached: z.array(
      z.object({
        familyId: Id,
        name: z.string(),
        reason: z.enum(["failed", "optedOut", "noMobile"]),
      }),
    ),
  }),
});

/** The announcement an alert puts in the app. */
export const alertNoticeId = (alertId: string) => `announcement-${alertId}`;

export type AlertTemplate = z.infer<typeof AlertTemplate>;
export type Alert = z.infer<typeof Alert>;

/** Emergency texts to every family (#23). Principal only. */
export const alertsProcedures = {
  audience: api
    .route({
      method: "GET",
      path: "/alerts/audience",
      summary: "Who an alert would reach right now",
    })
    .errors({ FORBIDDEN: {} })
    .output(
      z.object({
        families: z.number().int(),
        phones: z.number().int(),
        noMobile: z.number().int(),
        optedOut: z.number().int(),
        /** Whether staff would see it in the app: the school's setting (issue 734). */
        staff: z.boolean(),
      }),
    ),
  send: api
    .route({
      method: "POST",
      path: "/alerts",
      summary: "Text every family (or only the sender, for a test) and post an urgent announcement",
    })
    .errors({ FORBIDDEN: {} })
    .input(
      z.object({
        template: AlertTemplate,
        message: z.string().trim().min(1).max(1000),
        test: z.boolean(),
      }),
    )
    .output(Alert),
  latest: api
    .route({
      method: "GET",
      path: "/alerts/latest",
      summary: "The most recent real alert, so the principal is reminded to send All clear",
    })
    .errors({ FORBIDDEN: {} })
    .output(Alert.nullable()),
};

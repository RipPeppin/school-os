// Emergency texts to every family (#23).
// Principal only (access.ts). Texts go through an SmsSender (notifications.ts): development and tests
// use one that sends nothing, and production with no provider set up refuses before anything is
// saved. Which provider a school uses is #23's decision; this file only takes the configured one.
import { ORPCError } from "@orpc/server";
import { type Alert, alertNoticeId, smsSegments } from "@school-os/contract";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { authed, can } from "./access.ts";
import { school, wallTimeIn } from "./clock.ts";
import { config, type Config } from "./config.ts";
import { schoolSchema as t, type SchoolDb } from "./db/index.ts";
import { errorKind, log } from "./log.ts";
import { type SmsSender, twilioSms } from "./notifications.ts";
import { emit } from "./webhooks.ts";

const os = authed;

/** Accepts every text and sends none: every phone in development is fake. */
export const dryRunSms: SmsSender = async () => ({ kind: "accepted", status: "dry-run" });

/** The sender alerts use, or undefined when no provider is set up and sending must fail closed. */
export function alertSms(c: Config): SmsSender | undefined {
  if (c.dev) return dryRunSms;
  if (c.TWILIO_ACCOUNT_SID && c.TWILIO_AUTH_TOKEN && c.TWILIO_FROM)
    return twilioSms({
      sid: c.TWILIO_ACCOUNT_SID,
      token: c.TWILIO_AUTH_TOKEN,
      from: c.TWILIO_FROM,
    });
  return undefined;
}

const sms = alertSms(config);

type Reached = { id: string; name: string; phones: string[] };

/** Every family and the mobile phones of its guardians who receive notices. */
async function reach(db: SchoolDb): Promise<Reached[]> {
  const fm = t.familyMember;
  const families = await db.select().from(t.family).orderBy(asc(t.family.id));
  const phones = await db
    .selectDistinct({ familyId: fm.familyId, phone: t.person.phone })
    .from(fm)
    .innerJoin(t.person, eq(t.person.id, fm.personId))
    .where(
      and(
        eq(fm.kind, "guardian"),
        isNotNull(t.person.phone),
        // A guardian who left the school is texted nothing more (issue 537).
        eq(t.person.disabled, false),
        inArray(
          t.person.id,
          db
            .select({ id: t.guardianship.guardianId })
            .from(t.guardianship)
            .where(eq(t.guardianship.receivesNotices, true)),
        ),
      ),
    );
  return families.map((f) => ({
    id: f.id,
    name: f.name,
    phones: phones.flatMap((p) => (p.familyId === f.id && p.phone ? [p.phone] : [])),
  }));
}

/**
 * Texts each number once, 20 at a time, and says which ones the provider took.
 * shortcut: no retry and no opt-out list yet; a refused or failed text counts as failed, and the
 * report names the family so the office can call. Add both with #23's provider.
 */
async function textAll(sender: SmsSender, phones: string[], text: string) {
  const accepted = new Set<string>();
  for (let i = 0; i < phones.length; i += 20)
    // oxlint-disable-next-line no-await-in-loop -- 20 texts at a time, so the SMS provider isn't flooded
    await Promise.all(
      phones.slice(i, i + 20).map(async (to) => {
        const outcome = await sender(to, text).catch(() => undefined);
        if (outcome?.kind === "accepted") accepted.add(to);
      }),
    );
  return accepted;
}

export const alerts = {
  audience: os.alerts.audience.handler(async ({ context }) => {
    can.sendAlerts(context.viewer);
    const families = await reach(context.db);
    return {
      families: families.length,
      phones: families.reduce((n, f) => n + f.phones.length, 0),
      noMobile: families.filter((f) => f.phones.length === 0).length,
      optedOut: 0,
      staff: (await school(context.db)).staffAlerts,
    };
  }),

  send: os.alerts.send.handler(async ({ context, input }) => {
    const { db, schoolId, viewer: me } = context;
    can.sendAlerts(me);
    if (!sms)
      throw new ORPCError("SERVICE_UNAVAILABLE", {
        message:
          "No text was sent: no SMS provider is set up. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM.",
      });
    // Read before the first text, so a failed read stops here and the sender may safely try again.
    const { timeZone, staffAlerts } = await school(db);
    const sentAt = wallTimeIn(timeZone);
    const alertTo = staffAlerts ? "familiesAndStaff" : "families";
    // A test goes only to the sender's own phone.
    const families = input.test
      ? [{ id: me.id, name: me.familyName, phones: me.phone ? [me.phone] : [] }]
      : await reach(db);
    const phones = [...new Set(families.flatMap((f) => f.phones))];
    const accepted = await textAll(sms, phones, input.message);
    const alert: Alert = {
      id: `alert-${crypto.randomUUID()}`,
      schoolId,
      senderId: me.id,
      template: input.template,
      message: input.message,
      sentAt,
      test: input.test,
      segments: smsSegments(input.message).segments,
      report: {
        sent: phones.length,
        delivered: accepted.size,
        failed: phones.length - accepted.size,
        optedOut: 0,
        noMobile: families.filter((f) => f.phones.length === 0).length,
        notReached: families
          .filter((f) => !f.phones.some((p) => accepted.has(p)))
          .map((f) => ({
            familyId: f.id,
            name: f.name,
            reason: f.phones.length === 0 ? ("noMobile" as const) : ("failed" as const),
          })),
      },
    };
    // Families, and staff when the school shows them alerts, also see it at the top of the app, so a
    // missed text still reaches them. The texts are out by now: a notice that can't be saved is
    // reported to the sender, never an error that says nothing was sent.
    if (!input.test)
      try {
        // Its own transaction (a savepoint in a resendable request), so the report still saves.
        await db.transaction((tx) =>
          tx.insert(t.announcement).values({
            id: alertNoticeId(alert.id),
            schoolId,
            authorId: me.id,
            audience: { scope: "school" },
            title: (input.message.split(/[.!?\n]/)[0] || input.message).slice(0, 80),
            body: input.message,
            publishedAt: sentAt,
            urgent: true,
            alertTo,
          }),
        );
        alert.report.inApp = alertTo;
      } catch (error) {
        alert.report.inApp = "failed";
        log.error("posting an alert's notice failed", {
          alertId: alert.id,
          error: errorKind(error),
        });
      }
    await db.insert(t.alert).values(alert);
    if (!input.test) await emit(db, "alert.sent", { alertId: alert.id, template: input.template });
    return alert;
  }),

  latest: os.alerts.latest.handler(async ({ context }) => {
    can.sendAlerts(context.viewer);
    const [row] = await context.db
      .select()
      .from(t.alert)
      .where(eq(t.alert.test, false))
      .orderBy(desc(t.alert.sentAt), desc(t.alert.id))
      .limit(1);
    return row ?? null;
  }),
};

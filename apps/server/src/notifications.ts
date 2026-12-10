// Core notifications (issue 124, ADR 0005): any module sends a notice through `send`. Each recipient
// gets one notice in their in-app inbox, and a background job copies it by email (the baseline, with a
// sign-in link), Web Push (when they installed the app) and, for emergencies only, SMS (issue 23).
// Each recipient gets their own email, so split households never see each other's addresses.
import type { Language, PersonId } from "@school-os/contract";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { createTransport } from "nodemailer";
import { sendNotification } from "web-push";
import * as z from "zod";
import type { SchoolConnection, SchoolDb } from "./db/index.ts";
import {
  notice,
  noticeDelivery,
  person,
  guardianship,
  pushSubscription,
} from "./db/school-schema.ts";

export type EmailSender = (mail: { to: string; subject: string; text: string }) => Promise<void>;
export type SmsSender = (
  to: string,
  text: string,
) => Promise<{ status: string; id?: string | undefined }>;
export type PushSubscription = { endpoint: string; keys: { p256dh: string; auth: string } };
export type PushSender = (subscription: PushSubscription, payload: string) => Promise<void>;
export type DeliveryJob = { schoolId: string; noticeId: string };

export type NewNotice = {
  /** The text in English, for recipients with no language set or no translation below. */
  title: string;
  body: string;
  /** The same notice in other languages; each recipient gets the one for their language (ADR 0011). */
  translations?: Partial<Record<Language, { title: string; body: string }>>;
  /** Goes to every guardian whatever their settings, and by SMS as well (issue 23). */
  emergency?: boolean;
  people?: PersonId[];
  /** The guardians of these students who receive notices (all of them in an emergency). */
  guardiansOf?: PersonId[];
};

export type Notifications = ReturnType<typeof createNotifications>;

const pick = (n: NewNotice, language: Language | null | undefined) =>
  (language && n.translations?.[language]) || { title: n.title, body: n.body };

/** A person's notices, newest first. Served as `core.inbox`. */
export async function inbox(db: SchoolDb, personId: PersonId) {
  return db
    .select()
    .from(notice)
    .where(eq(notice.recipientId, personId))
    .orderBy(desc(notice.createdAt));
}

/** Saves one device's subscription; a device that changes hands moves to its new person. */
export async function savePushSubscription(
  db: SchoolDb,
  personId: PersonId,
  sub: PushSubscription,
) {
  await db
    .insert(pushSubscription)
    .values({ endpoint: sub.endpoint, personId, keys: sub.keys })
    .onConflictDoUpdate({
      target: pushSubscription.endpoint,
      set: { personId, keys: sub.keys },
    });
}

export function createNotifications(deps: {
  schoolFor: (schoolId: string) => Promise<SchoolConnection>;
  enqueue: (job: DeliveryJob) => Promise<unknown>;
  email: EmailSender;
  sms?: SmsSender | undefined;
  push?: PushSender | undefined;
  signInLink: (school: SchoolConnection, email: string) => Promise<string>;
}) {
  return {
    /** Stores one notice per recipient and queues its delivery. Returns the notice IDs. */
    async send({ schoolId, db }: SchoolConnection, input: NewNotice): Promise<string[]> {
      const recipients = new Set(input.people);
      if (input.guardiansOf?.length) {
        const links = await db
          .select({ id: guardianship.guardianId })
          .from(guardianship)
          .where(
            and(
              inArray(guardianship.studentId, input.guardiansOf),
              input.emergency ? undefined : eq(guardianship.receivesNotices, true),
            ),
          );
        for (const { id } of links) recipients.add(id);
      }
      // `separateHousehold` needs no filter: every guardian gets their own notice and email, and a
      // notice carries no other guardian's contact details (tested with split-household guardians).
      if (recipients.size === 0) return [];
      const languages = new Map(
        input.translations
          ? (
              await db
                .select({ id: person.id, language: person.language })
                .from(person)
                .where(inArray(person.id, [...recipients]))
            ).map((p) => [p.id, p.language])
          : [],
      );
      const rows = [...recipients].map((recipientId) => ({
        id: crypto.randomUUID(),
        schoolId,
        recipientId,
        ...pick(input, languages.get(recipientId)),
        emergency: input.emergency ?? false,
      }));
      await db.insert(notice).values(rows);
      for (const { id } of rows) await deps.enqueue({ schoolId, noticeId: id });
      return rows.map((r) => r.id);
    },

    inbox: (school: SchoolConnection, personId: PersonId) => inbox(school.db, personId),

    async deliveries({ db }: SchoolConnection, noticeId: string) {
      return db.select().from(noticeDelivery).where(eq(noticeDelivery.noticeId, noticeId));
    },

    savePushSubscription: (school: SchoolConnection, personId: PersonId, sub: PushSubscription) =>
      savePushSubscription(school.db, personId, sub),

    /** The job handler. A channel already sent is skipped, so a retry never sends twice. */
    async deliver({ schoolId, noticeId }: DeliveryJob) {
      const school = await deps.schoolFor(schoolId);
      const { db } = school;
      const [row] = await db
        .select({ notice, email: person.email, phone: person.phone })
        .from(notice)
        .innerJoin(person, eq(person.id, notice.recipientId))
        .where(eq(notice.id, noticeId));
      if (!row) return;
      const { notice: n } = row;
      const done = new Set(
        (
          await db
            .select({ channel: noticeDelivery.channel })
            .from(noticeDelivery)
            .where(
              and(
                eq(noticeDelivery.noticeId, noticeId),
                or(eq(noticeDelivery.status, "sent"), eq(noticeDelivery.channel, "sms")),
              ),
            )
        ).map((d) => d.channel),
      );
      const log = (channel: "email" | "push" | "sms", status: string, detail?: string) =>
        db
          .insert(noticeDelivery)
          .values({ id: crypto.randomUUID(), noticeId, channel, status, detail });

      if (row.email && !done.has("email")) {
        const link = await deps.signInLink(school, row.email);
        await deps.email({
          to: row.email,
          subject: n.title,
          text: `${n.body}\n\nOpen it in the school app: ${link}\n`,
        });
        await log("email", "sent");
      }
      if (deps.push && !done.has("push")) {
        const subs = await db
          .select()
          .from(pushSubscription)
          .where(eq(pushSubscription.personId, n.recipientId));
        const payload = JSON.stringify({ title: n.title, body: n.body, noticeId });
        for (const sub of subs) await deps.push(sub, payload);
        if (subs.length) await log("push", "sent");
      }
      // An SMS is logged whatever the provider says, and never retried, so nobody gets it twice.
      if (n.emergency && row.phone && deps.sms && !done.has("sms")) {
        try {
          const result = await deps.sms(row.phone, `${n.title}: ${n.body}`);
          await log("sms", result.status, result.id);
        } catch (error) {
          await log("sms", "failed", String(error));
        }
      }
    },
  };
}

/** Email over SMTP, for example `smtps://user:pass@smtp.example.com`. */
export function smtpEmail(url: string, from: string): EmailSender {
  const transport = createTransport(url);
  return async (mail) => {
    await transport.sendMail({ from, ...mail });
  };
}

/** Web Push with the school's VAPID keys. */
export function webPush(vapid: {
  subject: string;
  publicKey: string;
  privateKey: string;
}): PushSender {
  return async (subscription, payload) => {
    await sendNotification(subscription, payload, { vapidDetails: vapid });
  };
}

const TwilioReply = z.object({
  sid: z.string().optional(),
  status: z.string().optional(),
  message: z.string().optional(),
});

/** SMS through Twilio's Messages API. */
export function twilioSms(account: { sid: string; token: string; from: string }): SmsSender {
  return async (to, text) => {
    const res = await fetch(
      `https://api.twilio.com/2010-04-01/Accounts/${account.sid}/Messages.json`,
      {
        method: "POST",
        headers: { authorization: `Basic ${btoa(`${account.sid}:${account.token}`)}` },
        body: new URLSearchParams({ To: to, From: account.from, Body: text }),
      },
    );
    const json = TwilioReply.parse(await res.json());
    if (!res.ok) throw new Error(`Twilio ${res.status}: ${json.message ?? ""}`);
    return { status: json.status ?? "queued", id: json.sid };
  };
}

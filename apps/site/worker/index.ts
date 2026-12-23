import { DurableObject } from "cloudflare:workers";
import { site } from "../src/data/site.ts";
import { deleteExpiredSql, insertSql, insertValues, notice, receive } from "./applications.ts";

const day = 24 * 60 * 60 * 1000;

/** One JSON line. Never the application itself: it is personal data. */
const logError = (event: string, error: unknown) => {
  // oxlint-disable-next-line no-console -- Workers Logs reads the console.
  console.error(JSON.stringify({ event, error: error instanceof Error ? error.name : "unknown" }));
};

/**
 * Deletes old applications once a day. An alarm, not a Cron Trigger: the account's free plan
 * allows 5 of those and other sites use them all.
 */
export class Cleanup extends DurableObject<Env> {
  async start(): Promise<void> {
    if ((await this.ctx.storage.getAlarm()) === null) await this.alarm();
  }
  override async alarm(): Promise<void> {
    // Set the next one first, so a failed delete never ends the chain.
    await this.ctx.storage.setAlarm(Date.now() + day);
    await this.env.DB.prepare(deleteExpiredSql).run();
  }
}

export default {
  async fetch(request, env, ctx) {
    if (new URL(request.url).pathname !== "/api/applications") {
      return new Response(null, { status: 404 });
    }
    try {
      return await receive(request, {
        allow: async () => {
          const key = request.headers.get("CF-Connecting-IP") ?? "unknown";
          return (await env.APPLY_LIMIT.limit({ key })).success;
        },
        store: async (application) => {
          // Before saving, so no application is ever kept without its deletion arranged.
          await env.CLEANUP.getByName("applications").start();
          const saved = await env.DB.prepare(insertSql)
            .bind(...insertValues(application))
            .first();
          return saved !== null;
        },
        notify: (application) => {
          const { subject, text } = notice(application);
          ctx.waitUntil(
            env.EMAIL.send({
              from: { email: env.NOTICE_FROM, name: "school-os website" },
              to: site.contactEmail,
              replyTo: application.email,
              subject,
              text,
            }).catch((error: unknown) => logError("application.notice_failed", error)),
          );
        },
      });
    } catch (error) {
      logError("application.failed", error);
      return new Response(null, { status: 500 });
    }
  },
} satisfies ExportedHandler<Env>;

import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { secureHeaders } from "hono/secure-headers";
import { app, setNotifications } from "./app.ts";
import { signInLinkFor } from "./auth.ts";
import { CONTROL_DATABASE_URL, schoolById } from "./db/index.ts";
import { startJobs, type Jobs } from "./jobs.ts";
import {
  type DeliveryJob,
  createNotifications,
  smtpEmail,
  twilioSms,
  webPush,
} from "./notifications.ts";

const env = process.env;
const production = env["NODE_ENV"] === "production";
const origin = (hostname: string) =>
  production ? `https://${hostname}` : `http://${hostname}:${env["PORT"] ?? 3000}`;

// Copies by email, push and SMS go out only where they are configured; development prints email.
let jobs: Jobs<{ "notice.deliver": (job: DeliveryJob) => Promise<void> }> | undefined;
const notifications = createNotifications({
  schoolFor: schoolById,
  enqueue: (job) => {
    if (!jobs) throw new Error("Notices were sent before the job queue started.");
    return jobs.send("notice.deliver", job);
  },
  email: env["SMTP_URL"]
    ? smtpEmail(env["SMTP_URL"], env["MAIL_FROM"] ?? "no-reply@localhost")
    : async (mail) => console.info(`Email to ${mail.to}: ${mail.subject}\n${mail.text}`),
  push:
    env["VAPID_PUBLIC_KEY"] && env["VAPID_PRIVATE_KEY"]
      ? webPush({
          subject: env["VAPID_SUBJECT"] ?? "mailto:no-reply@localhost",
          publicKey: env["VAPID_PUBLIC_KEY"],
          privateKey: env["VAPID_PRIVATE_KEY"],
        })
      : undefined,
  sms:
    env["TWILIO_ACCOUNT_SID"] && env["TWILIO_AUTH_TOKEN"] && env["TWILIO_FROM"]
      ? twilioSms({
          sid: env["TWILIO_ACCOUNT_SID"],
          token: env["TWILIO_AUTH_TOKEN"],
          from: env["TWILIO_FROM"],
        })
      : undefined,
  signInLink: async (school, email) =>
    signInLinkFor(school, email, origin((await schoolById(school.schoolId)).hostname)),
});

setNotifications(notifications);

// Modules add their job handlers here as they arrive.
jobs = await startJobs(CONTROL_DATABASE_URL, {
  "notice.deliver": (job: DeliveryJob) => notifications.deliver(job),
});
// The built web app (the Docker image sets WEB_ROOT). Hashed assets cache for a year; every other
// path that isn't a file gets index.html, so deep links load the app.
if (env["WEB_ROOT"]) {
  const root = env["WEB_ROOT"];
  app.use("*", secureHeaders({ crossOriginResourcePolicy: false }));
  app.use(
    "/assets/*",
    serveStatic({
      root,
      onFound: (_path, c) => c.header("cache-control", "public, max-age=31536000, immutable"),
    }),
  );
  app.use("*", serveStatic({ root }));
  app.get("*", (c, next) =>
    /^\/(rpc|api|auth|files|calendar)\//.test(c.req.path)
      ? next()
      : serveStatic({
          root,
          path: "index.html",
          onFound: (_path, ctx) => ctx.header("cache-control", "no-cache"),
        })(c, next),
  );
}

const port = Number(env["PORT"] ?? 3000);
const server = serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () =>
  console.log(`school-os server on http://localhost:${port}`),
);
// docker stop sends SIGTERM: finish requests and running jobs, then exit.
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.once(signal, () => {
    server.close();
    void jobs?.stop().finally(() => process.exit(0));
  });

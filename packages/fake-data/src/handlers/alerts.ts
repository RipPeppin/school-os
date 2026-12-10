import { smsSegments } from "@school-os/contract";
import { type Helpers } from "./helpers.ts";

export function alertsHandlers(h: Helpers) {
  const { db, os, viewer, admin } = h;
  return {
    audience: os.alerts.audience.handler(({ context }) => {
      admin.principalOnly(viewer(context));
      const reached = admin.alertReach();
      return {
        families: reached.length,
        phones: reached.reduce((n, f) => n + f.phones.length, 0),
        noMobile: reached.filter((f) => !f.phones.length).length,
        optedOut: reached.reduce(
          (n, f) => n + f.phones.filter((p) => p.outcome === "optedOut").length,
          0,
        ),
      };
    }),
    send: os.alerts.send.handler(async ({ context, input }) => {
      const sender = admin.principalOnly(viewer(context));
      const sentAt = admin.stamp();
      const families = input.test
        ? [{ id: sender.id, name: sender.familyName, phones: [{ outcome: "delivered" }] }]
        : admin.alertReach();
      const phones = families.flatMap((f) => f.phones);
      const count = (o: string) => phones.filter((p) => p.outcome === o).length;
      const alert = {
        id: `alert-${db.alerts.length + 1}`,
        schoolId: db.school.id,
        senderId: sender.id,
        template: input.template,
        message: input.message,
        sentAt,
        test: input.test,
        segments: smsSegments(input.message).segments,
        report: {
          sent: phones.length - count("optedOut"),
          delivered: count("delivered"),
          failed: count("failed"),
          optedOut: count("optedOut"),
          noMobile: families.filter((f) => !f.phones.length).length,
          notReached: families
            .filter((f) => !f.phones.some((p) => p.outcome === "delivered"))
            .map((f) => ({
              familyId: f.id,
              name: f.name,
              reason: !f.phones.length
                ? ("noMobile" as const)
                : f.phones.some((p) => p.outcome === "failed")
                  ? ("failed" as const)
                  : ("optedOut" as const),
            })),
        },
      };
      db.alerts.push(alert);
      if (!input.test) {
        await admin.emit("alert.sent", { alertId: alert.id, template: input.template });
        // Families also see it at the top of the app, so a missed text still reaches them.
        db.announcements.push({
          id: `announcement-${alert.id}`,
          schoolId: db.school.id,
          authorId: sender.id,
          audience: { scope: "school" },
          title: input.message.split(/[.!?\n]/)[0]!.slice(0, 80),
          body: input.message,
          publishedAt: sentAt,
          urgent: true,
        });
      }
      return alert;
    }),
    latest: os.alerts.latest.handler(({ context }) => {
      admin.principalOnly(viewer(context));
      return db.alerts.filter((a) => !a.test).at(-1) ?? null;
    }),
  };
}

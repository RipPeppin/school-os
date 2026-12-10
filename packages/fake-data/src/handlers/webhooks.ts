import { ORPCError } from "@orpc/server";
import { type ErrorData, isPrivateEndpoint, WebhookEvent } from "@school-os/contract";
import { type Helpers } from "./helpers.ts";

export function webhooksHandlers(h: Helpers) {
  const { db, os, viewer, admin } = h;
  return {
    list: os.webhooks.list.handler(({ context }) => {
      admin.principalOnly(viewer(context));
      return { endpoints: db.webhookEndpoints, deliveries: [...db.webhookDeliveries].reverse() };
    }),
    create: os.webhooks.create.handler(({ context, input }) => {
      admin.principalOnly(viewer(context));
      if (isPrivateEndpoint(input.url) && !input.allowPrivate)
        throw new ORPCError("BAD_REQUEST", {
          message: "That address is on the school's own network.",
          data: { reason: "privateEndpoint" } satisfies ErrorData,
        });
      const key = crypto.getRandomValues(new Uint8Array(24));
      const secret = `whsec_${btoa(String.fromCharCode(...key))}`;
      const endpoint = {
        id: `endpoint-${db.webhookEndpoints.length + 1}-${Date.now().toString(36)}`,
        schoolId: db.school.id,
        url: input.url,
        events: input.events,
        paused: false,
        allowPrivate: input.allowPrivate,
        secretEnd: secret.slice(-4),
        createdAt: admin.stamp(),
      };
      admin.secrets.set(endpoint.id, secret);
      db.webhookEndpoints.push(endpoint);
      return { endpoint, secret };
    }),
    setPaused: os.webhooks.setPaused.handler(({ context, input }) => {
      admin.principalOnly(viewer(context));
      const endpoint = admin.endpoint(input.id);
      endpoint.paused = input.paused;
      return endpoint;
    }),
    delete: os.webhooks.delete.handler(({ context, input }) => {
      admin.principalOnly(viewer(context));
      db.webhookEndpoints.splice(db.webhookEndpoints.indexOf(admin.endpoint(input.id)), 1);
      admin.secrets.delete(input.id);
      return { ok: true };
    }),
    test: os.webhooks.test.handler(({ context, input }) => {
      admin.principalOnly(viewer(context));
      const endpoint = admin.endpoint(input.id);
      return admin.deliver(endpoint, endpoint.events[0]!, { test: "true" }, true);
    }),
    resend: os.webhooks.resend.handler(({ context, input }) => {
      admin.principalOnly(viewer(context));
      const old = db.webhookDeliveries.find((d) => d.id === input.deliveryId);
      if (!old) throw new ORPCError("NOT_FOUND");
      const { data: ids } = WebhookEvent.parse(JSON.parse(old.body));
      return admin.deliver(admin.endpoint(old.endpointId), old.event, ids, old.test);
    }),
  };
}

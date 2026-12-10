import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { auth } from "./auth.js";
import { router } from "./router.js";

const rpc = new RPCHandler(router);
const rest = new OpenAPIHandler(router);

export const app = new Hono();
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
app.use("/rpc/*", async (c, next) => {
  const { matched, response } = await rpc.handle(c.req.raw, { prefix: "/rpc", context: { headers: c.req.raw.headers } });
  return matched ? c.newResponse(response.body, response) : next();
});
app.use("/v1/*", async (c, next) => {
  const { matched, response } = await rest.handle(c.req.raw, { prefix: "/v1", context: { headers: c.req.raw.headers } });
  return matched ? c.newResponse(response.body, response) : next();
});

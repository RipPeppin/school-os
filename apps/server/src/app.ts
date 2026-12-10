// The HTTP server: the contract over oRPC's RPC protocol at /rpc (the web app) and as REST at /api
// (OpenAPI clients and the contract tests). Each request is served from its school's database.
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { authFor, signedInPerson } from "./auth.ts";
import { core, type Context } from "./core.ts";
import { schoolForHost } from "./db/index.ts";

/** The procedures served so far. Other modules join in their own pull requests (issue 108). */
export const router = { core };

export const app = new Hono();

app.get("/health", (c) => c.text("ok"));

app.on(["GET", "POST"], "/auth/*", async (c) => {
  const school = await schoolForHost(new URL(c.req.url).hostname);
  if (!school) return c.json({ message: "No school on this host." }, 404);
  return authFor(school).handler(c.req.raw);
});

function mount(prefix: `/${string}`, handler: RPCHandler<Context> | OpenAPIHandler<Context>) {
  app.use(`${prefix}/*`, async (c, next) => {
    const school = await schoolForHost(new URL(c.req.url).hostname);
    if (!school) return c.json({ message: "No school on this host." }, 404);
    const context: Context = {
      ...school,
      viewerId: await signedInPerson(school, c.req.raw.headers),
    };
    const { matched, response } = await handler.handle(c.req.raw, { prefix, context });
    return matched ? c.newResponse(response.body, response) : next();
  });
}

mount("/rpc", new RPCHandler(router));
mount("/api", new OpenAPIHandler(router));

// The HTTP server: the contract over oRPC's RPC protocol at /rpc (the web app) and as REST at /api
// (OpenAPI clients and the contract tests). Each request is served from its school's database.
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { core, type Context } from "./core.ts";
import { schoolForHost } from "./db/index.ts";

/** The procedures served so far. Other modules join in their own pull requests (issue 108). */
export const router = { core };

// shortcut: until sign-in exists (issue 109), development trusts the View as person in this header,
// and production refuses everyone. Remove it when Better Auth lands.
const DEV_VIEWER_HEADER = "x-viewer-id";
const trustViewerHeader = process.env.NODE_ENV !== "production";

export const app = new Hono();

app.get("/health", (c) => c.text("ok"));

function mount(prefix: `/${string}`, handler: RPCHandler<Context> | OpenAPIHandler<Context>) {
  app.use(`${prefix}/*`, async (c, next) => {
    const school = await schoolForHost(new URL(c.req.url).hostname);
    if (!school) return c.json({ message: "No school on this host." }, 404);
    const context: Context = {
      ...school,
      viewerId: trustViewerHeader ? c.req.header(DEV_VIEWER_HEADER) : undefined,
    };
    const { matched, response } = await handler.handle(c.req.raw, { prefix, context });
    return matched ? c.newResponse(response.body, response) : next();
  });
}

mount("/rpc", new RPCHandler(router));
mount("/api", new OpenAPIHandler(router));

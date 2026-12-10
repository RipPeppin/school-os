// The HTTP server: the contract over oRPC's RPC protocol at /rpc (the web app) and as REST at /api
// (OpenAPI clients and the contract tests). Each request is served from its school's database.
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { authFor, signedInPerson } from "./auth.ts";
import { announcements, calendar, feedForToken, messaging, publicFeed } from "./communication.ts";
import { core, type Context } from "./core.ts";
import type { Notifications } from "./notifications.ts";
import { schoolForHost } from "./db/index.ts";
import { ALLOWED_TYPES, createStorage, type FileStorage, MAX_FILE_BYTES } from "./storage.ts";

/** The procedures served so far. Other modules join in their own pull requests (issue 108). */
export const router = { core, announcements, calendar, messaging };

let notifications: Notifications | undefined;
/** Lets procedures send notices; main.ts passes the configured notifications. */
export const setNotifications = (n: Notifications) => {
  notifications = n;
};

export const app = new Hono();

app.get("/health", (c) => c.text("ok"));

// Calendar feeds (#36): calendar apps can't sign in, so the secret token in the link is the key.
app.get("/calendar/public.ics", async (c) => {
  const school = await schoolForHost(new URL(c.req.url).hostname);
  if (!school) return c.json({ message: "No school on this host." }, 404);
  return icsResponse(await publicFeed(school.db));
});
app.get("/calendar/feed/:file", async (c) => {
  const school = await schoolForHost(new URL(c.req.url).hostname);
  const feed = school && (await feedForToken(school.db, c.req.param("file").replace(/\.ics$/, "")));
  if (!feed) return c.json({ message: "No such feed." }, 404);
  return icsResponse(feed);
});
const icsResponse = ({ filename, ics }: { filename: string; ics: string }) =>
  new Response(ics, {
    headers: {
      "content-type": "text/calendar; charset=utf-8",
      "content-disposition": `inline; filename="${filename}"`,
      "cache-control": "private, no-store",
    },
  });

app.on(["GET", "POST"], "/auth/*", async (c) => {
  const school = await schoolForHost(new URL(c.req.url).hostname);
  if (!school) return c.json({ message: "No school on this host." }, 404);
  return authFor(school).handler(c.req.raw);
});

// Files (issue 123): signed-in people of the school upload and download through one storage adapter.
// shortcut: any signed-in person of the school can fetch a file by its unguessable key; check per-record access when a module links files to records.
let files: FileStorage | undefined;
const storage = () => (files ??= createStorage());

async function signedIn(req: Request) {
  const school = await schoolForHost(new URL(req.url).hostname);
  if (!school) return { error: 404 as const };
  if (!(await signedInPerson(school, req.headers))) return { error: 401 as const };
  return { school };
}

app.post("/files", async (c) => {
  const { school, error } = await signedIn(c.req.raw);
  if (!school)
    return c.json({ message: error === 404 ? "No school on this host." : "Sign in first." }, error);
  const file = (await c.req.formData()).get("file");
  if (!(file instanceof File)) return c.json({ message: "Send the file in a `file` field." }, 400);
  const upload = {
    name: file.name,
    type: file.type,
    body: new Uint8Array(await file.arrayBuffer()),
  };
  // Size and type are checked here; storage repeats the check for other callers.
  if (upload.body.byteLength > MAX_FILE_BYTES || !ALLOWED_TYPES.has(upload.type))
    return c.json(
      { message: "That file is too large or of a type the school doesn't accept." },
      400,
    );
  return c.json(await storage().put(school.schoolId, upload), 201);
});

app.get("/files/:key", async (c) => {
  const { school, error } = await signedIn(c.req.raw);
  if (!school)
    return c.json({ message: error === 404 ? "No school on this host." : "Sign in first." }, error);
  const file = await storage()
    .get(school.schoolId, c.req.param("key"))
    .catch(() => undefined); // An invalid key is just a missing file.
  if (!file) return c.json({ message: "No such file." }, 404);
  return new Response(new Blob([new Uint8Array(file.body)]), {
    headers: {
      "content-type": file.type,
      "content-disposition": "attachment",
      "x-content-type-options": "nosniff",
    },
  });
});

function mount(prefix: `/${string}`, handler: RPCHandler<Context> | OpenAPIHandler<Context>) {
  app.use(`${prefix}/*`, async (c, next) => {
    const school = await schoolForHost(new URL(c.req.url).hostname);
    if (!school) return c.json({ message: "No school on this host." }, 404);
    const context: Context = {
      ...school,
      viewerId: await signedInPerson(school, c.req.raw.headers),
      origin: new URL(c.req.url).origin,
      notify: notifications && ((notice) => notifications!.send(school, notice)),
    };
    const { matched, response } = await handler.handle(c.req.raw, { prefix, context });
    return matched ? c.newResponse(response.body, response) : next();
  });
}

mount("/rpc", new RPCHandler(router));
mount("/api", new OpenAPIHandler(router));

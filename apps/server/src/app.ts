// The HTTP server: the contract over oRPC's RPC protocol at /rpc (the web app) and as REST at /api
// (OpenAPI clients and the contract tests). Each request is served from its school's database.
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { authFor, signedInPerson } from "./auth.ts";
import { can } from "./access.ts";
import { assignments } from "./assignments.ts";
import { attendance } from "./attendance.ts";
import { gradebook } from "./gradebook.ts";
import { announcements, calendar, feedForToken, messaging, publicFeed } from "./communication.ts";
import { core, type Context } from "./core.ts";
import type { Notifications } from "./notifications.ts";

import { and, eq, isNull, lt, or, sql } from "drizzle-orm";
import type { PersonId } from "@school-os/contract";
import { schoolForHost, schoolSchema, type SchoolDb } from "./db/index.ts";
import { ALLOWED_TYPES, createStorage, type FileStorage, MAX_FILE_BYTES } from "./storage.ts";

/** The procedures served so far. Other modules join in their own pull requests (issue 108). */
export const router = {
  core,
  announcements,
  calendar,
  messaging,
  assignments,
  attendance,
  gradebook,
};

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
// A file downloads only through a record that links it (access.ts: can.readFile).
let files: FileStorage | undefined;
const storage = () => (files ??= createStorage());

async function signedIn(req: Request) {
  const school = await schoolForHost(new URL(req.url).hostname);
  if (!school) return { error: 404 as const };
  const personId = await signedInPerson(school, req.headers);
  if (!personId) return { error: 401 as const };
  return { school, personId };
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
  const { school, personId, error } = await signedIn(c.req.raw);
  if (!school)
    return c.json({ message: error === 404 ? "No school on this host." : "Sign in first." }, error);
  // Unlinked or not yours: the same answer as a missing file, so keys can't be probed.
  const [person] = await school.db
    .select()
    .from(schoolSchema.person)
    .where(eq(schoolSchema.person.id, personId));
  if (!person || !(await can.readFile(school.db, person, c.req.param("key"))))
    return c.json({ message: "No such file." }, 404);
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
    const sender = notifications;
    const context: Context = {
      ...school,
      viewerId: await signedInPerson(school, c.req.raw.headers),
      origin: new URL(c.req.url).origin,
      notify: sender && ((notice) => sender.send(school, notice)),
    };
    const key = c.req.header("idempotency-key");
    if (!key || !context.viewerId || c.req.method !== "POST") {
      const { matched, response } = await handler.handle(c.req.raw, { prefix, context });
      return matched ? c.newResponse(response.body, response) : next();
    }
    // A key counts once per person and procedure, so reusing one elsewhere never replays this answer.
    return once(school.db, context.viewerId, `${new URL(c.req.url).pathname} ${key}`, async () => {
      const { matched, response } = await handler.handle(c.req.raw, { prefix, context });
      return matched ? response : c.json({ message: "No such procedure." }, 404);
    });
  });
}

/** How long a saved answer is kept for resends (docs/privacy.md, Retention). */
export const IDEMPOTENCY_KEPT_FOR = "30 days";
/** A claim still without an answer after this was left by a crash mid-request; a resend runs again. */
export const IDEMPOTENCY_STUCK_AFTER = "5 minutes";

/**
 * Runs a change sent with an Idempotency-Key once per person and key (ADR 0003). A resend gets the
 * first answer; a failed change is forgotten so a retry runs it again.
 * shortcut: the change and its saved answer commit separately, so a crash between them can still run a resend twice; move into the handler's transaction if that bites.
 */
async function once(db: SchoolDb, personId: PersonId, key: string, run: () => Promise<Response>) {
  const r = schoolSchema.idempotentRequest;
  const mine = and(eq(r.personId, personId), eq(r.key, key));
  // Forget answers past their retention, and this key's claim if a crash left it unanswered.
  await db
    .delete(r)
    .where(
      or(
        lt(r.at, sql`now() - ${IDEMPOTENCY_KEPT_FOR}::interval`),
        and(mine, isNull(r.status), lt(r.at, sql`now() - ${IDEMPOTENCY_STUCK_AFTER}::interval`)),
      ),
    );
  const claimed = await db
    .insert(r)
    .values({ personId, key })
    .onConflictDoNothing()
    .returning({ key: r.key });
  if (claimed.length === 0) {
    const [saved] = await db.select().from(r).where(mine);
    if (saved?.status == null)
      return Response.json({ message: "This change is still being saved." }, { status: 409 });
    return new Response(saved.body, {
      status: saved.status,
      headers: { "content-type": "application/json" },
    });
  }
  try {
    const response = await run();
    if (!response.ok) {
      await db.delete(r).where(mine);
      return response;
    }
    const body = await response.text();
    await db.update(r).set({ status: response.status, body }).where(mine);
    return new Response(body, { status: response.status, headers: response.headers });
  } catch (error) {
    await db.delete(r).where(mine);
    throw error;
  }
}

mount("/rpc", new RPCHandler(router));
mount("/api", new OpenAPIHandler(router));

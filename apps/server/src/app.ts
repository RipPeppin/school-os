// The HTTP server: the contract over oRPC's RPC protocol at /rpc (the web app) and as REST at /api
// (OpenAPI clients and the contract tests). Each request is served from its school's database.
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { authFor, signedInPerson } from "./auth.ts";
import { assignments, canReadFile } from "./assignments.ts";
import { attendance } from "./attendance.ts";
import { gradebook } from "./gradebook.ts";
import {
  announcements,
  calendar,
  feedForToken,
  messaging,
  publicFeedIfOn,
} from "./communication.ts";
import { core, type Context } from "./core.ts";
import type { NewNotice, Notifications } from "./notifications.ts";

import { and, eq } from "drizzle-orm";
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
  const feed = await publicFeedIfOn(school.db);
  if (!feed) return c.json({ message: "The public feed is off." }, 404);
  return icsResponse(feed);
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
// A file downloads only through a record that links it (assignments.ts: canReadFile).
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
  if (!(await canReadFile(school.db, personId, c.req.param("key"))))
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
    // Notices wait until the request's writes commit: none for a change that rolls back, and no
    // row lock held while email and push go out.
    const notices: NewNotice[] = [];
    const context: Context = {
      ...school,
      viewerId: await signedInPerson(school, c.req.raw.headers),
      origin: new URL(c.req.url).origin,
      notify: sender && (async (notice) => void notices.push(notice)),
    };
    const key = c.req.header("idempotency-key");
    let response: Response;
    if (!key || !context.viewerId || c.req.method !== "POST") {
      const handled = await handler.handle(c.req.raw, { prefix, context });
      if (!handled.matched) return next();
      response = c.newResponse(handled.response.body, handled.response);
    } else {
      response = await once(school.db, context.viewerId, key, async (tx) => {
        const run = await handler.handle(c.req.raw, { prefix, context: { ...context, db: tx } });
        return run.matched ? run.response : c.json({ message: "No such procedure." }, 404);
      });
    }
    if (response.ok) for (const notice of notices) await sender?.send(school, notice);
    return response;
  });
}

class Undo {
  response: Response;
  constructor(response: Response) {
    this.response = response;
  }
}

/**
 * Runs a change sent with an Idempotency-Key once per person and key (ADR 0003). The change and its
 * saved answer commit in one transaction; a resend waits for it and gets the first answer, and a
 * failed change rolls back with its claim so a retry runs it again.
 */
async function once(
  db: SchoolDb,
  personId: PersonId,
  key: string,
  run: (tx: SchoolDb) => Promise<Response>,
) {
  const r = schoolSchema.idempotentRequest;
  const mine = and(eq(r.personId, personId), eq(r.key, key));
  try {
    return await db.transaction(async (tx) => {
      const claimed = await tx
        .insert(r)
        .values({ personId, key })
        .onConflictDoNothing()
        .returning({ key: r.key });
      if (claimed.length === 0) {
        const [saved] = await tx.select().from(r).where(mine);
        if (saved?.status == null)
          return Response.json({ message: "This change is still being saved." }, { status: 409 });
        return new Response(saved.body, {
          status: saved.status,
          headers: { "content-type": "application/json" },
        });
      }
      const response = await run(tx);
      if (!response.ok) throw new Undo(response);
      const body = await response.text();
      await tx.update(r).set({ status: response.status, body }).where(mine);
      return new Response(body, { status: response.status, headers: response.headers });
    });
  } catch (error) {
    if (error instanceof Undo) return error.response;
    throw error;
  }
}

mount("/rpc", new RPCHandler(router));
mount("/api", new OpenAPIHandler(router));

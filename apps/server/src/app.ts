// The HTTP server: the contract over oRPC's RPC protocol at /rpc (the web app) and as REST at /api
// (OpenAPI clients and the contract tests). Each request is served from its school's database.
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { StandardOpenAPIMatcher } from "@orpc/openapi/standard";
import { RPCHandler } from "@orpc/server/fetch";
import {
  type StandardMatcher,
  type StandardMatchResult,
  StandardRPCMatcher,
} from "@orpc/server/standard";
import { createHash } from "node:crypto";
import { Hono, type Context as HonoContext, type MiddlewareHandler } from "hono";
import { createMiddleware } from "hono/factory";
import { clientIp, crossOrigin, inlineScriptHashes, rateLimit } from "./request-guards.ts";
import { secureHeaders } from "hono/secure-headers";
import * as z from "zod";
import { routePath } from "hono/route";
import { bodyLimit } from "hono/body-limit";
import { authFor, connectClassroom, googleToken, signedInPerson, signedInViewer } from "./auth.ts";
import { incidents, saveIncident } from "./incidents.ts";
import { lunch } from "./lunch.ts";
import { ORPCError } from "@orpc/server";
import { logServerErrors, type ServerFault } from "./server-errors.ts";
import { config } from "./config.ts";
import { can, forgetSchoolWide, schoolWide, withAccess, type StaffChange } from "./access.ts";
import { schoolToday, todayIn } from "./clock.ts";
import { assignments } from "./assignments.ts";
import { attendance } from "./attendance.ts";
import { exports } from "./exports.ts";
import { feedback } from "./feedback.ts";
import { documents } from "./documents.ts";
import { surveys } from "./surveys.ts";
import { imports } from "./imports.ts";
import { gradebook } from "./gradebook.ts";
import { announcements } from "./announcements.ts";
import { memo } from "./memo.ts";
import { calendar, feedForToken, publicFeedIfOn } from "./calendar.ts";
import { messaging, stillReads } from "./messaging.ts";
import { staffHub } from "./staff-hub/index.ts";
import {
  changed as staffChanged,
  closeStaffStreams,
  events as staffEvents,
  wakeStaff,
} from "./staff-hub/live.ts";
import {
  mayReadUpload,
  policyOf,
  reconcileMembership,
  stamp,
  staffViewerFromSnapshot,
} from "./staff-hub/access.ts";
import { discussions } from "./discussions.ts";
import { quizzes } from "./quizzes.ts";
import { conferences } from "./conferences.ts";
import { projects } from "./projects.ts";
import { groupCallOff } from "./group-call-off.ts";
import { groups } from "./groups.ts";
import { alerts } from "./alerts.ts";
import { links } from "./links.ts";
import { drills } from "./drills.ts";
import { students } from "./students.ts";
import { webhooks } from "./webhooks.ts";
import { standards } from "./standards.ts";
import { rubrics } from "./rubrics.ts";
import { units } from "./units.ts";
import { home } from "./home.ts";
import { searchPeople, find, answer } from "./search.ts";
import { names, changeName } from "./nicknames.ts";
import { core, type Context } from "./core.ts";
import type { NewNotice, Notifications } from "./notifications.ts";

import { and, eq, lt, sql } from "drizzle-orm";
import { MAX_IMPORT_BYTES, type PersonId, SafePath, usesStaffHub } from "@school-os/contract";
import {
  controlDb,
  schoolForHost,
  schoolSchema,
  type SchoolConnection,
  type SchoolDb,
} from "./db/index.ts";
import { indexUpload } from "./attachment-text.ts";
import { errorKind, log } from "./log.ts";
import {
  ALLOWED_TYPES,
  createStorage,
  FileRejected,
  type FileStorage,
  MAX_FILE_BYTES,
  matchesUploadType,
  OutsideFile,
  requestedBytes,
} from "./storage.ts";
import { publicOrigin } from "./origin.ts";

/** The procedures served so far. Other modules join in their own pull requests (issue 108). */
export const router = {
  core: { ...core, search: searchPeople, names, changeName, find, answer },
  announcements,
  calendar,
  messaging,
  staffHub,
  assignments,
  attendance,
  gradebook,
  imports,
  exports,
  feedback,
  incidents,
  lunch,
  units,
  rubrics,
  discussions,
  quizzes,
  conferences,
  projects,
  groups: { ...groups, ...groupCallOff },
  alerts,
  drills,
  students,
  webhooks,
  home,
  links,
  documents,
  surveys,
  memo,
  standards,
};

let notifications: Notifications | undefined;
let hostAlert: ((schoolId: string) => Promise<unknown>) | undefined;
/** Lets procedures send notices and tell the host about feedback; main.ts passes both. */
export const setNotifications = (
  n: Notifications,
  tellHost?: (schoolId: string) => Promise<unknown>,
) => {
  notifications = n;
  hostAlert = tellHost;
};

type Env = { Variables: { school: SchoolConnection } };
export const app = new Hono<Env>();

/** Finds the school a request's host name belongs to, for every route that needs one. */
const withSchool = createMiddleware<Env>(async (c, next) => {
  const school = await schoolForHost(new URL(c.req.url).hostname);
  if (!school) return c.json({ message: "No school on this host." }, 404);
  c.set("school", school);
  return next();
});

let pageScripts: string[] = [];
/** main.ts passes the built index.html, so the CSP lets its inline theme script run and no other. */
export const allowPageScripts = (html: string) => {
  pageScripts = inlineScriptHashes(html);
};

// Before every route, so API, sign-in and file responses carry them too. Resources load from this
// origin only (Cross-Origin-Resource-Policy: same-origin, the default).
// Hono's own handler prints the error, and a failed query's message holds its parameters, such as
// session tokens. log.error keeps only the error's kind.
app.onError((error, c) => {
  if ("getResponse" in error) return error.getResponse();
  log.error("request failed", { path: routePath(c), error });
  return c.json({ message: "Something went wrong." }, 500);
});

app.use("*", secureHeaders());
app.use("*", async (c, next) => {
  await next();
  c.header(
    "content-security-policy",
    [
      "default-src 'self'",
      `script-src 'self' ${pageScripts.join(" ")}`.trim(),
      // The UI library sets style attributes and injects style tags.
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "media-src 'self' blob:",
      "font-src 'self' data:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  );
  c.header(
    "permissions-policy",
    "camera=(), microphone=(self), geolocation=(), payment=(), usb=(), browsing-topics=()",
  );
});

// Student records and submissions must not stay in a shared lab browser's cache.
const noStore = createMiddleware(async (c, next) => {
  await next();
  c.header("cache-control", "private, no-store");
});
for (const path of [
  "/rpc/*",
  "/api/*",
  "/auth/*",
  "/classroom/*",
  "/files",
  "/files/*",
  "/staff-hub/events",
])
  app.use(path, noStore);

// A page on another origin, a sibling subdomain included, can't make changes with a visitor's
// cookies (SameSite=Lax lets those through for same-site requests).
const sameOrigin = createMiddleware(async (c, next) => {
  if (
    !["GET", "HEAD", "OPTIONS"].includes(c.req.method) &&
    crossOrigin(c.req.raw.headers, c.req.url, config.dev)
  )
    return c.json({ message: "Requests from other sites are refused." }, 403);
  return next();
});
for (const path of ["/rpc/*", "/api/*", "/files"]) app.use(path, sameOrigin);

/** Calls per minute to /rpc and /api for one person, or one address when signed out. */
export const RPC_CALLS_PER_MINUTE = 600;
/** Calendar feed fetches per minute from one address. Calendar apps poll every few hours. */
export const FEED_FETCHES_PER_MINUTE = 60;
/** Uploads per hour for one person: room for a few submissions with ten attachments each. */
export const UPLOADS_PER_HOUR = 60;
const rpcCalls = rateLimit(RPC_CALLS_PER_MINUTE, 60_000);
const feedFetches = rateLimit(FEED_FETCHES_PER_MINUTE, 60_000);
const uploads = rateLimit(UPLOADS_PER_HOUR, 60 * 60_000);
const tooMany = (c: HonoContext) =>
  c.json({ message: "Too many requests. Try again in a minute." }, 429);

let draining = false;
/** main.ts calls this on SIGTERM, so health checks fail and Caddy stops sending new requests. */
export const startDraining = () => {
  draining = true;
};

// Docker's health check and compose's service_healthy: ready only while the control database answers.
app.get("/health", async (c) => {
  if (draining) return c.text("shutting down", 503);
  try {
    await controlDb.execute(sql`select 1`);
    return c.text("ok");
  } catch (error) {
    log.error("health check: control database unreachable", { error });
    return c.text("control database unreachable", 503);
  }
});
// Before anyone signs in, the sign-in screen asks which ways in this server offers.
app.get("/sign-in-methods", (c) =>
  c.json({ google: !!(config.GOOGLE_CLIENT_ID && config.GOOGLE_CLIENT_SECRET) }),
);

// Refuse oversized bodies before reading them, so one request can't exhaust the process's memory.
const tooLarge = bodyLimit({
  maxSize: 1024 * 1024,
  onError: (c) => c.json({ message: "That request is too large." }, 413),
});
// An import, of records or of curriculum standards, carries a file of up to 20 MB of UTF-8
// (MAX_IMPORT_BYTES); JSON escaping can double the quotes and backslashes in it, plus room for the decisions.
const importTooLarge = bodyLimit({
  maxSize: 2 * MAX_IMPORT_BYTES + 1024 * 1024,
  onError: (c) => c.json({ message: "That file is too large to import." }, 413),
});
const isImport = (path: string) => /^\/(rpc|api)\/(imports|standards)(\/|$)/.test(path);
const limited: MiddlewareHandler = (c, next) =>
  (isImport(c.req.path) ? importTooLarge : tooLarge)(c, next);
app.use("/auth/*", tooLarge);
app.use("/rpc/*", limited);
app.use("/api/*", limited);
// Uploads: refuse a declared oversize body at once. Not bodyLimit, which buffers a body sent without
// a length; storage counts the bytes as they stream instead.
app.use("/files", async (c, next) => {
  if (Number(c.req.header("content-length") ?? 0) > MAX_FILE_BYTES)
    return c.json(
      { message: "That file is too large or of a type the school doesn't accept." },
      413,
    );
  return next();
});
app.use("/calendar/*", withSchool);
app.use("/auth/*", withSchool);
app.use("/classroom/*", withSchool);
app.use("/files", withSchool);
app.use("/files/*", withSchool);
app.use("/staff-hub/events", withSchool);
// Calendar feeds (#36): calendar apps can't sign in, so the secret token in the link is the key.
app.get("/calendar/public.ics", async (c) => {
  const feed = await publicFeedIfOn(c.var.school.db);
  if (!feed) return c.json({ message: "The public feed is off." }, 404);
  return icsResponse(feed);
});
app.get("/calendar/feed/:file", async (c) => {
  // Before the lookup, which counts each fetch with a write.
  if (!feedFetches(clientIp(c.req.raw.headers))) return tooMany(c);
  const feed = await feedForToken(c.var.school.db, c.req.param("file").replace(/\.ics$/, ""));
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

// Signing out ends the person's open Staff Hub streams at once, not at their next recheck.
app.post("/auth/sign-out", async (c) => {
  const { school } = c.var;
  const personId = await signedInPerson(school, c.req.raw.headers);
  const res = await authFor(school).handler(c.req.raw);
  if (res.ok && personId) await closeStaffStreams(school, personId);
  return res;
});
app.on(["GET", "POST"], "/auth/*", (c) => authFor(c.var.school).handler(c.req.raw));

// Google's consent for the Classroom import (#22), then back to the screen that asked.
app.get("/classroom/connect", async (c) => {
  if (!(await signedInPerson(c.var.school, c.req.raw.headers)))
    return c.json({ message: "Sign in first." }, 401);
  const returnTo = SafePath.safeParse(c.req.query("returnTo") ?? "/import");
  if (!returnTo.success) return c.body(null, 400);
  return connectClassroom(c.var.school, c.req.raw.headers, returnTo.data);
});

// Files (issue 123): signed-in people of the school upload and download through one storage adapter.
// A file downloads only through a record that links it (access.ts: can.readFile).
let files: FileStorage | undefined;
const storage = () => (files ??= createStorage());

app.post("/files", async (c) => {
  const { school } = c.var;
  const personId = await signedInPerson(school, c.req.raw.headers);
  if (!personId) return c.json({ message: "Sign in first." }, 401);
  const [person] = await school.db
    .select()
    .from(schoolSchema.person)
    .where(eq(schoolSchema.person.id, personId));
  const staffFile = c.req.header("x-staff-hub") === "1";
  if (!person || person.disabled || !can.uploadFile(person))
    return c.json({ message: "Your role doesn't upload files." }, 403);
  if (staffFile) {
    const [actor] = await withAccess(school.db, [person]);
    if (!actor || !usesStaffHub(actor) || !(await policyOf(school.db)).enabled)
      return c.json({ message: "No access." }, 403);
  }
  // Counted per school and person, so a loop of uploads can't fill the host's disk.
  if (!uploads(`${school.schoolId} ${personId}`)) return tooMany(c);
  // The request body is the file itself, streamed to storage; storage checks its real type and size.
  const type = c.req.header("content-type")?.split(";")[0]?.trim() ?? "";
  const body = c.req.raw.body;
  const refused = () =>
    c.json({ message: "That file is too large or of a type the school doesn't accept." }, 400);
  if (!body || !ALLOWED_TYPES.has(type)) return refused();
  try {
    const stored = await storage().put(school.schoolId, { type, body });
    if (staffFile) {
      if (!matchesUploadType(stored.key, type)) {
        await storage().remove(school.schoolId, stored.key);
        return refused();
      }
      await school.db
        .insert(schoolSchema.hubUpload)
        .values({ key: stored.key, personId, type, at: stamp() });
    }
    await indexUpload(storage(), school, stored.key).catch((error: unknown) =>
      log.warn("attachment indexing deferred", { error: errorKind(error) }),
    );
    return c.json(stored, 201);
  } catch (error) {
    if (error instanceof FileRejected) return refused();
    throw error;
  }
});

app.get("/files/:key", async (c) => {
  const { school } = c.var;
  const personId = await signedInPerson(school, c.req.raw.headers);
  if (!personId) return c.json({ message: "Sign in first." }, 401);
  // Unlinked or not yours: the same answer as a missing file, so keys can't be probed.
  const [person] = await withAccess(
    school.db,
    await school.db.select().from(schoolSchema.person).where(eq(schoolSchema.person.id, personId)),
  );
  const key = c.req.param("key");
  const absent = () => c.json({ message: "No such file." }, 404);
  if (!person || person.disabled) return absent();
  const viewer = {
    db: school.db,
    viewer: person,
    today: await schoolToday(school.db),
    schoolId: school.schoolId,
  };
  const [staffFile] = await school.db
    .select({ key: schoolSchema.hubUpload.key })
    .from(schoolSchema.hubUpload)
    .where(eq(schoolSchema.hubUpload.key, key));
  // A key from a staff chat never becomes public through an assignment referencing that key.
  if (!(staffFile ? await mayReadUpload(viewer, key) : await can.readFile(viewer, key)))
    return absent();
  const range =
    staffFile && !c.req.header("if-range") ? requestedBytes(c.req.header("range")) : undefined;
  const file = await storage()
    .get(school.schoolId, key, range)
    .catch((error: unknown) => {
      if (!(error instanceof OutsideFile)) throw error;
      return new Response(null, {
        status: 416,
        headers: {
          "cache-control": "private, no-store",
          ...(error.size !== undefined && { "content-range": `bytes */${error.size}` }),
        },
      });
    });
  if (!file) return absent();
  if (file instanceof Response) return file;
  return new Response(file.body, {
    status: file.contentRange ? 206 : 200,
    headers: {
      ...(staffFile && { "accept-ranges": "bytes" }),
      ...(file.contentRange && { "content-range": file.contentRange }),
      "content-type": file.type,
      "content-length": String(file.size),
      "cache-control": "private, no-store",
      "content-disposition":
        staffFile && /^(image|audio|video)\//.test(file.type) ? "inline" : "attachment",
      "x-content-type-options": "nosniff",
    },
  });
});

// Staff Hub live events (Server-Sent Events): who may see what changed, never what was said.
app.get("/staff-hub/events", async (c) => {
  const { school } = c.var;
  const signed = await signedInViewer(school, c.req.raw.headers);
  if (!signed) return c.json({ message: "Sign in first." }, 401);
  const row =
    signed.person ??
    (
      await school.db
        .select()
        .from(schoolSchema.person)
        .where(eq(schoolSchema.person.id, signed.personId))
    )[0];
  const hot = await schoolWide(school.db, school.schoolId);
  const today = todayIn(hot.timeZone);
  const [viewer] = row ? await withAccess(school.db, [row], { hot, today }) : [];
  const refused = () => c.json({ message: "No access." }, 403);
  if (!viewer || viewer.disabled || !usesStaffHub(viewer)) return refused();
  const watch = c.req.query("watch");
  try {
    return await staffEvents(
      { ...school, viewer, viewerId: viewer.id, today, origin: "" },
      watch && watch.length <= 200 ? watch : undefined,
      c.req.raw.signal,
    );
  } catch (error) {
    if (error instanceof ORPCError && error.status === 403) return refused();
    throw error;
  }
});

/**
 * Whether a resent Idempotency-Key gets this procedure's saved reply. Never for a read: its reply would
 * be a second copy of student data, and a replay would skip the access check (issue 720).
 */
function savesReply({ path, procedure }: NonNullable<StandardMatchResult>) {
  const { route, meta }: { route: { method?: string }; meta: { reads?: boolean } } =
    procedure["~orpc"];
  if (route.method === "GET" || meta.reads) return false;
  // Hub changes recheck current membership even on replay. The sender's client ID is
  // committed with the message, so a resend never posts twice.
  if (path[0] === "staffHub") return false;
  // A saved survey answer would keep who sent it with a hash of what they answered (issue 484).
  // The path can't say whether a survey is named, so this holds for every survey.
  // A webhook's signing secret and a private feed link are shown once; a saved copy would sit in plain
  // text for 30 days and in backups. A resend runs again and gives a new one (issue 723).
  return !["surveys.answer", "webhooks.create", "calendar.resetFeed"].includes(path.join("."));
}

function mount(
  prefix: `/${string}`,
  handler: RPCHandler<Context> | OpenAPIHandler<Context>,
  matcher: StandardMatcher,
) {
  matcher.init(router);
  app.use(`${prefix}/*`, withSchool, async (c, next) => {
    const { school } = c.var;
    const sender = notifications;
    const alert = hostAlert;
    // Notices wait until the request's writes commit: none for a change that rolls back, and no
    // row lock held while they are queued.
    const notices: NewNotice[] = [];
    const stored: string[] = [];
    let storedInTransaction = false;
    let tellHost = false;
    let schoolWideChanged = false;
    const changedStaff: { people: PersonId[]; change: StaffChange | undefined }[] = [];
    const signed = await signedInViewer(school, c.req.raw.headers);
    // Saved after the request, outside its transaction: a failed change rolls back, its incident stays.
    const faults: ServerFault[] = [];
    const context: Context = {
      ...school,
      viewerId: signed?.personId,
      viewerRow: signed?.person,
      staffViewer: staffViewerFromSnapshot,
      origin: publicOrigin(school.hostname ?? new URL(c.req.url).hostname, c.req.url),
      notify: sender && (async (notice) => void notices.push(notice)),
      storeNotices:
        sender &&
        (async (tx, list) =>
          void stored.push(...(await sender.store({ ...school, db: tx }, list)))),
      tellHost: alert && (async () => void (tellHost = true)),
      recordFault: (fault) => faults.push(fault),
      schoolWideChanged: async (tx) => {
        // A client switching workers must see the same revision and notice changed rosters.
        await staffChanged({ db: tx }, await reconcileMembership(tx));
        schoolWideChanged = true;
      },
      staffChanged: (people, change) => {
        changedStaff.push({ people, change });
      },
      googleToken: () => googleToken(school, c.req.raw.headers),
    };
    const caller = context.viewerId
      ? `${school.schoolId} ${context.viewerId}`
      : clientIp(c.req.raw.headers);
    // Off on a development server, like Better Auth's own limit: the parallel browser checks act as
    // one fake person from many tabs at once. Tests (NODE_ENV=test) still check it.
    if (config.NODE_ENV !== "development" && !rpcCalls(caller)) return tooMany(c);
    const key = c.req.header("idempotency-key");
    let response: Response;
    // The procedure the handler will run, found with its own matcher and path rule.
    const match =
      key && c.req.method === "POST"
        ? await matcher.match(
            "POST",
            `/${new URL(c.req.url).pathname.replace(prefix, "").replace(/^\/|\/$/g, "")}`,
          )
        : undefined;
    if (!key || !context.viewerId || !match || !savesReply(match)) {
      const handled = await handler.handle(c.req.raw, { prefix, context });
      if (!handled.matched) return next();
      response = c.newResponse(handled.response.body, handled.response);
    } else {
      // A key counts once per person and procedure, so reusing one elsewhere never replays this answer.
      const { viewerId } = context;
      response = await once(
        school.db,
        viewerId,
        `${new URL(c.req.url).pathname} ${key}`,
        // A clone, so the handler can still read the body.
        createHash("sha256")
          .update(await c.req.raw.clone().text())
          .digest("hex"),
        async (tx) => {
          const run = await handler.handle(c.req.raw, { prefix, context: { ...context, db: tx } });
          if (!run.matched) return c.json({ message: "No such procedure." }, 404);
          // The outbox: notices commit with the change, so a crash before they are queued, or a
          // resend that replays the saved answer, still leaves them for the recovery sweep.
          if (run.response.ok && sender) {
            stored.push(...(await sender.store({ ...school, db: tx }, notices)));
            storedInTransaction = true;
          }
          return run.response;
        },
        // Closed to them since (issue 789): the resend runs again, and is refused as it would be now.
        async (tx, body) =>
          match.path[0] !== "messaging" || (await stillReads(tx, viewerId, threadIdsIn(body))),
      );
    }
    // After the commit, so no request can cache the rows from before it (access.ts: schoolWide).
    if (schoolWideChanged) forgetSchoolWide(school.schoolId);
    if (response.ok) {
      if (schoolWideChanged) wakeStaff(school.schoolId);
      else
        for (const { people, change } of changedStaff) wakeStaff(school.schoolId, people, change);
    }
    for (const fault of faults) {
      try {
        // oxlint-disable-next-line no-await-in-loop -- a request has at most a fault or two, each saved on its own
        await saveIncident(school.db, {
          ...fault,
          schoolId: school.schoolId,
          source: "server",
          route: new URL(c.req.url).pathname,
        });
      } catch (error) {
        // The log line already has the code, so a database that is down loses only the row.
        log.error("saving an incident failed", { ref: fault.ref, error: errorKind(error) });
      }
    }
    if (!response.ok) return response;
    // A queue that is down must not fail a change that committed: the sweep queues them later.
    try {
      if (sender) {
        if (!storedInTransaction) stored.push(...(await sender.store(school, notices)));
        await sender.enqueue(school, stored);
      }
      if (tellHost) await alert?.(school.schoolId);
    } catch (error) {
      log.error("queuing after a change failed", {
        schoolId: school.schoolId,
        error: errorKind(error),
      });
    }
    return response;
  });
}

/** How long a saved answer is kept for resends (docs/privacy.md, Retention). */
export const IDEMPOTENCY_KEPT_FOR = "30 days";

/** The conversations a saved messaging answer holds: one or several, wrapped in `json` by /rpc. */
const SavedThreads = z
  .preprocess(
    (body) => [z.object({ json: z.unknown() }).safeParse(body).data?.json ?? body].flat(),
    z.array(z.object({ id: z.string() })),
  )
  .transform((threads) => threads.map((th) => th.id));
const threadIdsIn = (body: string) => SavedThreads.parse(JSON.parse(body));

class Undo {
  response: Response;
  constructor(response: Response) {
    this.response = response;
  }
}

const REUSED_KEY = "This Idempotency-Key was used for a different request.";

/**
 * Runs a change sent with an Idempotency-Key once per person and key (ADR 0003). The change and its
 * saved answer commit in one transaction; a resend waits for it and gets the first answer, and a
 * failed change rolls back with its claim so a retry runs it again. A saved answer the person may no
 * longer see (`stillTheirs`) isn't sent: the request runs again instead.
 */
async function once(
  db: SchoolDb,
  personId: PersonId,
  key: string,
  requestHash: string,
  run: (tx: SchoolDb) => Promise<Response>,
  stillTheirs: (tx: SchoolDb, body: string) => Promise<boolean>,
) {
  const r = schoolSchema.idempotentRequest;
  const mine = and(eq(r.personId, personId), eq(r.key, key));
  await db.delete(r).where(lt(r.at, sql`now() - ${IDEMPOTENCY_KEPT_FOR}::interval`));
  try {
    return await db.transaction(async (tx) => {
      const claimed = await tx
        .insert(r)
        .values({ personId, key, requestHash })
        .onConflictDoNothing()
        .returning({ key: r.key });
      if (claimed.length === 0) {
        const [saved] = await tx.select().from(r).where(mine);
        if (saved?.requestHash != null && saved.requestHash !== requestHash)
          return Response.json(
            // `json` is oRPC's error shape, so the offline queue can tell this 422 from any other.
            {
              message: REUSED_KEY,
              json: {
                defined: false,
                code: "IDEMPOTENCY_KEY_REUSED",
                status: 422,
                message: REUSED_KEY,
              },
            },
            { status: 422 },
          );
        if (saved?.status == null)
          return Response.json({ message: "This change is still being saved." }, { status: 409 });
        if (saved.body === null || (await stillTheirs(tx, saved.body)))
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

mount(
  "/rpc",
  new RPCHandler(router, { clientInterceptors: [logServerErrors] }),
  new StandardRPCMatcher(),
);
mount(
  "/api",
  new OpenAPIHandler(router, { clientInterceptors: [logServerErrors] }),
  new StandardOpenAPIMatcher(),
);

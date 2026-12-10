// The HTTP server: the contract over oRPC's RPC protocol at /rpc (the web app) and as REST at /api
// (OpenAPI clients and the contract tests). Each request is served from its school's database.
import { OpenAPIHandler } from "@orpc/openapi/fetch";
import { RPCHandler } from "@orpc/server/fetch";
import { Hono } from "hono";
import { authFor, signedInPerson } from "./auth.ts";
import { assignments, canReadFile } from "./assignments.ts";
import { core, type Context } from "./core.ts";
import { schoolForHost } from "./db/index.ts";
import { ALLOWED_TYPES, createStorage, type FileStorage, MAX_FILE_BYTES } from "./storage.ts";

/** The procedures served so far. Other modules join in their own pull requests (issue 108). */
export const router = { core, assignments };

export const app = new Hono();

app.get("/health", (c) => c.text("ok"));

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

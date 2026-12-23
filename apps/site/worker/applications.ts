import {
  type Application,
  parseApplication,
  planChoices,
  trapField,
} from "../src/data/application.ts";

/** Room for every field at its longest, in any script. */
const maxBytes = 16_384;

/**
 * Saves one application, unless 50 arrived in the last 24 hours: a flood must not fill the
 * database or the owner's inbox. Saves nothing and returns no row when it is full.
 */
export const insertSql = `
  INSERT INTO applications (school, name, role, email, students, plan, note)
  SELECT ?, ?, ?, ?, ?, ?, ?
  WHERE (SELECT count(*) FROM applications WHERE created_at > datetime('now', '-1 day')) < 50
  RETURNING id`;
export const insertValues = (a: Application) =>
  [a.school, a.name, a.role, a.email, a.students, a.plan, a.note] as const;

/** The page promises this period (components/sections/Apply.astro). */
export const deleteExpiredSql =
  "DELETE FROM applications WHERE created_at < datetime('now', '-12 months')";

/** What the handler needs from Cloudflare, so tests run it without an account. */
export interface Services {
  /** False when this visitor sent too many requests in the last minute. */
  allow: () => Promise<boolean>;
  /** False when the day's limit is reached. */
  store: (application: Application) => Promise<boolean>;
  /** Runs after the answer. A failure here never loses an application. */
  notify: (application: Application) => void;
}

const answer = (status: number, body: object = {}) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function readJson(request: Request): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return undefined;
  }
}

/** Answers POST /api/applications. Nothing here reads an application back. */
export async function receive(request: Request, services: Services): Promise<Response> {
  if (request.method !== "POST") {
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }
  if (request.headers.get("Origin") !== new URL(request.url).origin) return answer(403);
  if (!request.headers.get("Content-Type")?.startsWith("application/json")) return answer(415);
  const bytes = Number(request.headers.get("Content-Length"));
  if (!(bytes > 0 && bytes <= maxBytes)) return answer(413);
  if (!(await services.allow())) return answer(429);

  const input = await readJson(request);
  if (typeof input !== "object" || input === null) return answer(400);
  // Not a fake success: a browser that filled the hidden field in for a person must not lose their application.
  if (new Map<string, unknown>(Object.entries(input)).get(trapField)) return answer(400);
  const parsed = parseApplication(input);
  if (!parsed.ok) return answer(422, { errors: parsed.errors });

  if (!(await services.store(parsed.value))) return answer(503);
  services.notify(parsed.value);
  return answer(201);
}

/** Plain text only, so nothing a stranger typed can run or change how the email looks. */
export const notice = (a: Application) => ({
  subject: `school-os application: ${a.school}`,
  text: [
    "A school applied on the Plans page. This text comes from a public form, so check before you trust a link.",
    "",
    `School: ${a.school}`,
    `Name: ${a.name}`,
    `Role: ${a.role}`,
    `Email: ${a.email}`,
    `Students: ${a.students}`,
    `Plan: ${planChoices[a.plan]}`,
    "Note:",
    ...(a.note || "(none)").split("\n").map((line) => `> ${line}`),
  ].join("\n"),
});

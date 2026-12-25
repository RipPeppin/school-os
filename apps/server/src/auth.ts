// Sign-in with Better Auth (ADR 0010, issue 109): Google for staff on Google Workspace, an email link
// for parents without Google (issue 10), and in development a picker of the fake people, like View as.
// Each school's accounts and sessions live in its own database (ADR 0004), so each school has its
// own Better Auth instance. A sign-in account always maps to one existing person: nobody signs up.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { magicLink } from "better-auth/plugins/magic-link";
import { CLASSROOM_SCOPES, PersonId } from "@school-os/contract";
import { and, eq, inArray, sql } from "drizzle-orm";
import * as z from "zod";
import { config } from "./config.ts";
import { devPrint, errorKind, log } from "./log.ts";
import { configuredEmail } from "./notifications.ts";
import {
  controlDb,
  controlSchema,
  schoolSchema as t,
  type SchoolConnection,
  type SchoolDb,
} from "./db/index.ts";
import { batched, byId, shared } from "./db/share.ts";
import { publicOrigin } from "./origin.ts";

const secret =
  config.BETTER_AUTH_SECRET ??
  (config.dev ? "development-only-secret-not-for-production-use-0123456789" : undefined);

const authSecret = () => {
  // main.ts refuses to start without it (productionProblems); this guards any other entry point.
  if (!secret) throw new Error("Set BETTER_AUTH_SECRET.");
  return secret;
};

/** Seals a secret the server must read back, such as a webhook's signing key, as Better Auth seals Google tokens. */
export const sealSecret = (data: string) => symmetricEncrypt({ key: authSecret(), data });
export const openSecret = (data: string) => symmetricDecrypt({ key: authSecret(), data });

/** Development: email links go here (and to the terminal) instead of being sent. */
export const devOutbox: { email: string; url: string }[] = [];

/**
 * Sends an email link, but only to an address that belongs to a person of this school, so the
 * sign-in form can't be used to send the school's mail to anyone.
 */
async function sendMagicLink(db: SchoolDb, { email, url }: { email: string; url: string }) {
  if (!(await personWithEmail(db, email))) return;
  if (configuredEmail) {
    await configuredEmail({
      to: email,
      subject: "Your sign-in link",
      text: `Open this link to sign in. It works once, for a few minutes.\n\n${url}\n`,
    });
    return;
  }
  if (!config.dev)
    throw new APIError("NOT_IMPLEMENTED", { message: "Email sign-in is not set up." });
  devOutbox.push({ email, url });
  devPrint(`Sign-in link for ${email}: ${url}`);
}

/** Development only: sign in as any person of this school, the server side of View as. */
const devSignIn = ({ db }: SchoolConnection) =>
  ({
    id: "dev-sign-in",
    endpoints: {
      devSignIn: createAuthEndpoint(
        "/dev/sign-in",
        { method: "POST", body: z.object({ personId: PersonId }) },
        async (ctx) => {
          const { personId } = ctx.body;
          const [person] = await db.select().from(t.person).where(eq(t.person.id, personId));
          if (!person) throw new APIError("NOT_FOUND", { message: "No such person." });
          const users = ctx.context.internalAdapter;
          const accountOf = async () =>
            (
              await db
                .select({ id: t.authUser.id })
                .from(t.authUser)
                .where(eq(t.authUser.personId, personId))
            )[0];
          const existing = await accountOf();
          const user = existing
            ? await users.findUserById(existing.id)
            : await users
                .createUser(
                  {
                    name: `${person.givenName} ${person.familyName}`,
                    // The person's own address, so a later email link finds the same account.
                    email: person.email ?? `${personId}@dev.invalid`,
                    emailVerified: true,
                    personId,
                  },
                  { method: "dev-sign-in" },
                )
                .catch(async (error: unknown) => {
                  // A first sign-in in another tab made the account meanwhile (parallel browser checks).
                  const made = await accountOf();
                  if (!made) throw error;
                  return users.findUserById(made.id);
                });
          if (!user) throw new APIError("INTERNAL_SERVER_ERROR");
          const session = await users.createSession(user.id);
          if (!session) throw new APIError("FORBIDDEN", { message: "This person is disabled." });
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ personId });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;

/** Is the person behind this sign-in account disabled (left the school)? Unknown counts as disabled. */
async function accountDisabled(db: SchoolDb, userId: string) {
  const [row] = await db
    .select({ disabled: t.person.disabled })
    .from(t.authUser)
    .innerJoin(t.person, eq(t.person.id, t.authUser.personId))
    .where(eq(t.authUser.id, userId));
  return row?.disabled ?? true;
}

/** The private and loopback ranges Caddy reaches the app from inside Docker (compose.yaml). */
const DOCKER_PROXIES = [
  "127.0.0.0/8",
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "::1/128",
  "fc00::/7",
];

/** A comma-separated setting as a list, without spaces or empty entries. */
export const listSetting = (value: string | undefined) =>
  value
    ?.split(",")
    .map((s) => s.trim())
    .filter(Boolean);

const personWithEmail = async (db: SchoolDb, email: string) =>
  (
    await db
      .select({ id: t.person.id })
      .from(t.person)
      .where(eq(sql`lower(${t.person.email})`, email.toLowerCase()))
  )[0];

/** `rateLimit` defaults to production only, as in Better Auth; tests turn it on to check it. */
export function createAuth(school: SchoolConnection, { rateLimit = !config.dev } = {}) {
  const { db } = school;
  const { GOOGLE_CLIENT_ID: googleId, GOOGLE_CLIENT_SECRET: googleSecret } = config;
  // Links and cookies use the school's https address in production (origin.ts).
  const baseURL = !config.dev && school.hostname ? publicOrigin(school.hostname) : undefined;
  return betterAuth({
    basePath: "/auth",
    baseURL,
    secret: authSecret(),
    trustedOrigins:
      listSetting(config.TRUSTED_ORIGINS) ?? (baseURL ? [baseURL] : ["http://localhost:5173"]),
    rateLimit: { enabled: rateLimit },
    // Better Auth prints a failed query whole, with its parameters such as the session token.
    logger: {
      log: (level, message, ...details) => {
        if (level !== "error" && level !== "warn") return;
        log[level]("sign-in", {
          note: message.split("Failed query")[0],
          errors: details.filter((d) => d instanceof Error).map(errorKind),
        });
      },
    },
    // Caddy forwards each family's own address in X-Forwarded-For; without trusting it, every request
    // would share one rate-limit bucket and one busy morning would lock the whole school out.
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["x-forwarded-for"],
        trustedProxies: listSetting(config.TRUSTED_PROXIES) ?? DOCKER_PROXIES,
      },
    },
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: t.authUser,
        session: t.authSession,
        account: t.authAccount,
        verification: t.authVerification,
      },
    }),
    // Google tokens (a Classroom refresh token among them) are stored encrypted with the auth secret.
    account: { encryptOAuthTokens: true },
    user: { additionalFields: { personId: { type: "string", required: true, input: false } } },
    socialProviders:
      googleId && googleSecret
        ? {
            google: {
              clientId: googleId,
              clientSecret: googleSecret,
            },
          }
        : {},
    databaseHooks: {
      user: {
        create: {
          // Google or an email link: the address must belong to a person here, or sign-in fails.
          before: async (user) => {
            if (typeof user["personId"] === "string") return { data: user };
            const person = await personWithEmail(db, user.email);
            return person ? { data: { ...user, personId: person.id } } : false;
          },
        },
      },
      // Every sign-in way (Google, email link, the development picker) ends here.
      session: {
        create: {
          before: async (session) =>
            (await accountDisabled(db, session.userId)) ? false : { data: session },
        },
      },
    },
    plugins: [
      magicLink({ sendMagicLink: (link) => sendMagicLink(db, link) }),
      ...(config.dev ? [devSignIn(school)] : []),
    ],
  });
}

export type Auth = ReturnType<typeof createAuth>;
const bySchool = new Map<string, { db: SchoolConnection["db"]; auth: Auth }>();

/** The sign-in service for one school, made again when the school's pool was replaced (db/index.ts). */
export function authFor(school: SchoolConnection): Auth {
  const known = bySchool.get(school.schoolId);
  if (known?.db === school.db) return known.auth;
  const auth = createAuth(school);
  bySchool.set(school.schoolId, { db: school.db, auth });
  return auth;
}

/** When `school-os revoke-sessions` last ran for this school: sessions created before then are over. */
async function sessionsRevokedAt(schoolId: string) {
  const [row] = await revocations(controlDb, schoolId);
  return row?.revokedAt ? new Date(row.revokedAt) : undefined;
}

const revocations = shared((db: typeof controlDb, schoolId: string) =>
  db
    .select({ revokedAt: controlSchema.school.sessionsRevokedAt })
    .from(controlSchema.school)
    .where(eq(controlSchema.school.id, schoolId)),
);

/** The first value of a cookie, read as better-call reads it. */
function readCookie(header: string, name: string) {
  for (const part of header.split(";")) {
    const at = part.indexOf("=");
    if (at === -1 || part.slice(0, at).trim() !== name) continue;
    let value = part.slice(at + 1).trim();
    if (value.startsWith('"')) value = value.slice(1, -1);
    try {
      return value.includes("%") ? decodeURIComponent(value) : value;
    } catch {
      return value;
    }
  }
  return undefined;
}

/** A Better Auth signed cookie's value, false when the signature is wrong (better-call's getSignedCookie). */
function signed(value: string | undefined, key: string) {
  if (!value) return undefined;
  const at = value.lastIndexOf(".");
  if (at < 1) return undefined;
  const token = value.slice(0, at);
  const signature = Buffer.from(value.slice(at + 1));
  // Compared as text: a lenient base64 decode would accept signatures better-call refuses.
  const expected = Buffer.from(createHmac("sha256", key).update(token).digest("base64"));
  return signature.length === expected.length && timingSafeEqual(signature, expected)
    ? token
    : false;
}

/** The slow path: Better Auth reads, and when due extends, the session itself. */
async function viaBetterAuth(school: SchoolConnection, headers: Headers) {
  const [session, revokedAt] = await Promise.all([
    authFor(school).api.getSession({ headers }),
    sessionsRevokedAt(school.schoolId),
  ]);
  if (!session) return undefined;
  if (revokedAt && new Date(session.session.createdAt) <= revokedAt) return undefined;
  // A person disabled after signing in is out on their next request.
  if (await accountDisabled(school.db, session.user.id)) return undefined;
  return { personId: PersonId.parse(session.user.personId), person: undefined };
}

/** The sessions with these tokens, each with its person, for every request that arrives at once. */
const sessionRows = batched(async (db: SchoolDb, tokens: string[]) => {
  const s = t.authSession;
  const rows = await db
    .select({ token: s.token, expiresAt: s.expiresAt, createdAt: s.createdAt, person: t.person })
    .from(s)
    .innerJoin(t.authUser, eq(t.authUser.id, s.userId))
    .innerJoin(t.person, eq(t.person.id, t.authUser.personId))
    .where(inArray(s.token, tokens));
  return byId(rows, (r) => r.token);
});

/**
 * The person signed in on this request with their row, or undefined. Every request asks, so a
 * session that needs nothing from Better Auth is checked here in one query beside the control
 * database's: the cookie's signature, the session, its account and person. A session due to be
 * extended, or a configuration this does not mirror, goes through Better Auth.
 */
export async function signedInViewer(school: SchoolConnection, headers: Headers) {
  const auth = authFor(school);
  const ctx = await auth.$context;
  const header = headers.get("cookie");
  // createAuth sets no cookie cache, secondary storage or refresh option. Mirror any it gains.
  const token = signed(
    header ? readCookie(header, ctx.authCookies.sessionToken.name) : undefined,
    ctx.secret,
  );
  if (!token) return undefined;
  const [[row], revokedAt] = await Promise.all([
    sessionRows(school.db, token),
    sessionsRevokedAt(school.schoolId),
  ]);
  if (!row) return undefined;
  const { expiresIn, updateAge } = ctx.sessionConfig;
  const remember = !signed(
    header ? readCookie(header, ctx.authCookies.dontRememberToken.name) : undefined,
    ctx.secret,
  );
  const due =
    remember && row.expiresAt.valueOf() - expiresIn * 1000 + updateAge * 1000 <= Date.now();
  // Better Auth deletes an expired session and extends one that is due.
  if (row.expiresAt < new Date() || due) return viaBetterAuth(school, headers);
  // `school-os revoke-sessions` invalidates every session created before it ran.
  if (revokedAt && row.createdAt <= revokedAt) return undefined;
  // A person disabled after signing in is out on their next request.
  if (row.person.disabled) return undefined;
  return { personId: PersonId.parse(row.person.id), person: row.person };
}

/** The person signed in on this request, or undefined. */
export async function signedInPerson(school: SchoolConnection, headers: Headers) {
  return (await signedInViewer(school, headers))?.personId;
}

/** How long an email link works, as Better Auth's magic-link default. */
const LINK_SECONDS = 300;

/**
 * A one-time sign-in link on `origin` (the school's address) for a notice email to carry. It is made
 * here, not through `/auth/sign-in/magic-link`, so a school-wide notice never uses up the sign-in
 * rate limit, and each link has its own token, so links made at once never cross. The token is the
 * one the magic-link plugin itself stores and redeems at `/auth/magic-link/verify`.
 */
export async function signInLinkFor(
  school: SchoolConnection,
  email: string,
  origin: string,
  callbackURL = "/",
) {
  const token = randomBytes(32).toString("base64url");
  const { internalAdapter } = await authFor(school).$context;
  await internalAdapter.createVerificationValue({
    identifier: `magic-link:${token}`,
    value: JSON.stringify({ type: "magic-link", email }),
    expiresAt: new Date(Date.now() + LINK_SECONDS * 1000),
  });
  const url = new URL("/auth/magic-link/verify", origin);
  url.searchParams.set("token", token);
  url.searchParams.set("callbackURL", callbackURL);
  return url.toString();
}

/**
 * The signed-in person's Google access token and the scopes it carries, refreshed if needed, for the
 * Classroom import (#22). "notConnected": no Google account linked; "expired": Google refused to
 * refresh it, so they must connect again.
 */
export async function googleToken(
  school: SchoolConnection,
  headers: Headers,
): Promise<{ token: string; scopes: string[] } | "notConnected" | "expired"> {
  const auth = authFor(school);
  const session = await auth.api.getSession({ headers });
  if (!session) return "notConnected";
  const [account] = await school.db
    .select({ id: t.authAccount.id })
    .from(t.authAccount)
    .where(and(eq(t.authAccount.userId, session.user.id), eq(t.authAccount.providerId, "google")));
  if (!account) return "notConnected";
  try {
    const { accessToken, scopes } = await auth.api.getAccessToken({
      body: { accountId: account.id, userId: session.user.id },
    });
    return accessToken ? { token: accessToken, scopes } : "expired";
  } catch {
    return "expired";
  }
}

/**
 * Starts Google's consent for read-only Classroom access, linked to the signed-in person, and comes
 * back to `callbackURL`. A browser navigation, not an RPC: Better Auth keeps the OAuth state in a cookie.
 */
export async function connectClassroom(
  school: SchoolConnection,
  headers: Headers,
  callbackURL: string,
): Promise<Response> {
  const res = await authFor(school).api.linkSocialAccount({
    headers,
    body: {
      provider: "google",
      scopes: [...CLASSROOM_SCOPES],
      callbackURL,
      disableRedirect: true,
      // A refresh token, so the import still reads after the first hour; only this flow asks for it (#22).
      additionalParams: { access_type: "offline", prompt: "consent" },
    },
    asResponse: true,
  });
  const body: unknown = await res.json().catch(() => undefined);
  const url = body && typeof body === "object" ? Reflect.get(body, "url") : undefined;
  if (!res.ok || typeof url !== "string" || !url) return new Response(null, { status: 400 });
  const out = new Response(null, { status: 302, headers: { location: url } });
  for (const cookie of res.headers.getSetCookie()) out.headers.append("set-cookie", cookie);
  return out;
}

// Sign-in with Better Auth (ADR 0010, issue 109): Google for staff on Google Workspace, an email link
// for parents without Google (issue 10), and in development a picker of the fake people, like View as.
// Each school's accounts and sessions live in its own database (ADR 0004), so each school has its
// own Better Auth instance. A sign-in account always maps to one existing person: nobody signs up.
import { betterAuth, type BetterAuthPlugin } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthEndpoint } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { magicLink } from "better-auth/plugins/magic-link";
import { PersonId } from "@school-os/contract";
import { eq, sql } from "drizzle-orm";
import * as z from "zod";
import { smtpEmail } from "./notifications.ts";
import { controlDb, controlSchema, schoolSchema as t, type SchoolConnection } from "./db/index.ts";
import { publicOrigin } from "./origin.ts";

const production = process.env["NODE_ENV"] === "production";

const secret =
  process.env["BETTER_AUTH_SECRET"] ??
  (production ? undefined : "development-only-secret-not-for-production-use-0123456789");
if (!secret) throw new Error("Set BETTER_AUTH_SECRET.");

/** Development: email links go here (and to the console) instead of being sent. */
export const devOutbox: { email: string; url: string }[] = [];

// Email goes over SMTP when SMTP_URL is set (issue 124); without it, production refuses.
const mailer = process.env["SMTP_URL"]
  ? smtpEmail(process.env["SMTP_URL"], process.env["MAIL_FROM"] ?? "no-reply@localhost")
  : undefined;

/** Links being made for a notice email, which carries the link itself instead of a second email. */
const captured = new Map<string, (url: string) => void>();

async function sendMagicLink({ email, url }: { email: string; url: string }) {
  const capture = captured.get(email);
  if (capture) return capture(url);
  if (mailer)
    return mailer({
      to: email,
      subject: "Your sign-in link",
      text: `Open this link to sign in. It works once, for a few minutes.\n\n${url}\n`,
    });
  if (production)
    throw new APIError("NOT_IMPLEMENTED", { message: "Email sign-in is not set up." });
  devOutbox.push({ email, url });
  // oxlint-disable-next-line no-console -- development only: the link goes to the terminal instead of email.
  console.info(`Sign-in link for ${email}: ${url}`);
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
          const [existing] = await db
            .select({ id: t.authUser.id })
            .from(t.authUser)
            .where(eq(t.authUser.personId, personId));
          const user = existing
            ? await users.findUserById(existing.id)
            : await users.createUser(
                {
                  name: `${person.givenName} ${person.familyName}`,
                  // The person's own address, so a later email link finds the same account.
                  email: person.email ?? `${personId}@dev.invalid`,
                  emailVerified: true,
                  personId,
                },
                { method: "dev-sign-in" },
              );
          if (!user) throw new APIError("INTERNAL_SERVER_ERROR");
          const session = await users.createSession(user.id);
          await setSessionCookie(ctx, { session, user });
          return ctx.json({ personId });
        },
      ),
    },
  }) satisfies BetterAuthPlugin;

function createAuth(school: SchoolConnection) {
  const { db } = school;
  const googleId = process.env["GOOGLE_CLIENT_ID"];
  const googleSecret = process.env["GOOGLE_CLIENT_SECRET"];
  // Links and cookies use the school's https address in production (origin.ts).
  const baseURL = production && school.hostname ? publicOrigin(school.hostname) : undefined;
  return betterAuth({
    basePath: "/auth",
    baseURL,
    secret,
    trustedOrigins:
      process.env["TRUSTED_ORIGINS"]?.split(",") ??
      (baseURL ? [baseURL] : ["http://localhost:5173"]),
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: t.authUser,
        session: t.authSession,
        account: t.authAccount,
        verification: t.authVerification,
      },
    }),
    user: { additionalFields: { personId: { type: "string", required: true, input: false } } },
    socialProviders:
      googleId && googleSecret
        ? { google: { clientId: googleId, clientSecret: googleSecret } }
        : {},
    databaseHooks: {
      user: {
        create: {
          // Google or an email link: the address must belong to a person here, or sign-in fails.
          before: async (user) => {
            if (typeof user["personId"] === "string") return { data: user };
            const [person] = await db
              .select({ id: t.person.id })
              .from(t.person)
              .where(eq(sql`lower(${t.person.email})`, user.email.toLowerCase()));
            return person ? { data: { ...user, personId: person.id } } : false;
          },
        },
      },
    },
    plugins: [magicLink({ sendMagicLink }), ...(production ? [] : [devSignIn(school)])],
  });
}

export type Auth = ReturnType<typeof createAuth>;
const bySchool = new Map<string, Auth>();

/** The sign-in service for one school. */
export function authFor(school: SchoolConnection): Auth {
  let auth = bySchool.get(school.schoolId);
  if (!auth) {
    auth = createAuth(school);
    bySchool.set(school.schoolId, auth);
  }
  return auth;
}

/** The person signed in on this request, or undefined. */
export async function signedInPerson(school: SchoolConnection, headers: Headers) {
  const session = await authFor(school).api.getSession({ headers });
  if (!session) return undefined;
  // `school-os revoke-sessions` invalidates every session created before it ran.
  const [row] = await controlDb
    .select({ revokedAt: controlSchema.school.sessionsRevokedAt })
    .from(controlSchema.school)
    .where(eq(controlSchema.school.id, school.schoolId));
  if (row?.revokedAt && new Date(session.session.createdAt) <= new Date(row.revokedAt))
    return undefined;
  return PersonId.parse(session.user.personId);
}

/** A one-time sign-in link on `origin` (the school's address) for a notice email to carry. */
export async function signInLinkFor(
  school: SchoolConnection,
  email: string,
  origin: string,
  callbackURL = "/",
) {
  let url = "";
  // shortcut: two links made for one address at the same moment would cross; fine for one worker.
  captured.set(email, (u) => (url = u));
  try {
    // Through the handler, so the link is built from this origin as for a request from the app.
    const res = await authFor(school).handler(
      new Request(`${origin}/auth/sign-in/magic-link`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, callbackURL }),
      }),
    );
    if (!res.ok) throw new Error(`Sign-in link failed: ${res.status} ${await res.text()}`);
  } finally {
    captured.delete(email);
  }
  return url;
}

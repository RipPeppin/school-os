import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { db, schema } from "./db/index.js";

const dev = process.env.NODE_ENV !== "production";

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? "http://localhost:7101",
  // shortcut: fixed dev secret, set BETTER_AUTH_SECRET before any real deployment
  secret: process.env.BETTER_AUTH_SECRET ?? "dev-only-secret-change-me-0123456789abcdef",
  database: drizzleAdapter(db, { provider: "pg", schema }),
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID ?? "placeholder-client-id",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "placeholder-client-secret",
    },
  },
  // Dev-only sign-in path so tests can get a session. Real users sign in with Google.
  emailAndPassword: { enabled: dev },
});

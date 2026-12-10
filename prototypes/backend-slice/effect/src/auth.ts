import { betterAuth } from "better-auth"
import { bearer } from "better-auth/plugins"
import pg from "pg"
import { DATABASE_URL } from "./db.ts"

const isDev = process.env.NODE_ENV !== "production"

// Better Auth needs node-postgres; @effect/sql-pg speaks its own protocol, so this is a second pool.
export const authPool = new pg.Pool({ connectionString: DATABASE_URL, max: 4 })

export const auth = betterAuth({
  baseURL: process.env.BETTER_AUTH_URL ?? "http://127.0.0.1:7102",
  secret: process.env.BETTER_AUTH_SECRET ?? "dev-only-secret-change-me-0123456789abcdef",
  database: authPool,
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID ?? "placeholder-client-id",
      clientSecret: process.env.GOOGLE_CLIENT_SECRET ?? "placeholder-client-secret"
    }
  },
  // Dev-only sign-in path: email + password exists only outside production, so tests can get a session.
  emailAndPassword: { enabled: isDev },
  plugins: [bearer()]
})

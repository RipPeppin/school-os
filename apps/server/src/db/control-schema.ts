// The control database: the list of schools and where each one's database is (ADR 0004).
// Nothing about people or classes ever goes here.
import { jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/** Admin commands run with `--idempotency-key`: a retry with the same key returns this result (ADR 0008).
 * `command` hashes every option value; rows go after 30 days (docs/privacy.md). */
export const adminRun = pgTable("admin_run", {
  key: text().primaryKey(),
  command: text().notNull(),
  result: jsonb().notNull(),
  at: timestamp({ withTimezone: true, mode: "string" }).notNull().defaultNow(),
});

export const school = pgTable("school", {
  id: text().primaryKey(),
  /** The host name requests for this school arrive on, without a port. */
  hostname: text().notNull().unique(),
  databaseUrl: text("database_url").notNull(),
  /** Sessions and keys issued before this moment are invalid (`school-os revoke-sessions`). */
  sessionsRevokedAt: timestamp("sessions_revoked_at", { withTimezone: true, mode: "string" }),
});

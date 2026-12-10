// The control database: the list of schools and where each one's database is (ADR 0004).
// Nothing about people or classes ever goes here.
import { pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const school = pgTable("school", {
  id: text().primaryKey(),
  /** The host name requests for this school arrive on, without a port. */
  hostname: text().notNull().unique(),
  databaseUrl: text("database_url").notNull(),
  /** Sessions and keys issued before this moment are invalid (`school-os revoke-sessions`). */
  sessionsRevokedAt: timestamp("sessions_revoked_at", { withTimezone: true, mode: "string" }),
});

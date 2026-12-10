import { defineConfig } from "drizzle-kit";

// Writes migrations only (`pnpm db:generate`); src/db/migrate.ts applies them.
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/control-schema.ts",
  out: "./drizzle/control",
});

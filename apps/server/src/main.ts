import { serve } from "@hono/node-server";
import { app } from "./app.ts";
import { CONTROL_DATABASE_URL } from "./db/index.ts";
import { startJobs } from "./jobs.ts";

// Modules add their job handlers here as they arrive.
const jobs = await startJobs(CONTROL_DATABASE_URL, {});
process.once("SIGTERM", () => void jobs.stop());

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: app.fetch, port, hostname: "0.0.0.0" }, () =>
  console.log(`school-os server on http://localhost:${port}`),
);

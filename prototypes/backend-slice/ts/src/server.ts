import { serve } from "@hono/node-server";
import { app } from "./app.js";
import { startWorker } from "./jobs.js";

await startWorker();
const port = Number(process.env.PORT ?? 7101);
serve({ fetch: app.fetch, port }, () => console.log(`listening on http://localhost:${port}`));

// Generated people only. Never load real student, parent or staff data (AGENTS.md).
// The fake school's seed: `pnpm db:seed` and the server's tests load it into PostgreSQL. The app never
// imports it, so fake data never reaches the browser (issue 305).
export { DEMO, TODAY, generateDataset, type Dataset } from "./generate.ts";

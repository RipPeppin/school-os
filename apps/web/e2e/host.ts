import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const server = fileURLToPath(new URL("../../server/", import.meta.url));

/** The host's command about one person on the journeys' own school (playwright.config.ts). */
export const host = (personId: string, command: string, ...more: string[]) =>
  execFileSync(
    process.execPath,
    [
      `--env-file=${server}dev.env`,
      `${server}src/admin.ts`,
      "admin",
      command,
      ...["--school", "school-cedar-hill", "--person", personId, "--reason", "journey"],
      ...more,
    ],
    { env: { ...process.env, CONTROL_DATABASE_URL: process.env["E2E_CONTROL_DATABASE_URL"] } },
  );

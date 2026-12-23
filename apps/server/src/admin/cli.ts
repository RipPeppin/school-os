// The command table, help text, argument parsing, idempotency keys and exit codes of `school-os`.
// Every command returns one result object; `--json` prints it, failures print {reason, message, next}.
import { createHmac } from "node:crypto";
import { parseArgs } from "node:util";
import { eq, lt, sql } from "drizzle-orm";
import { config } from "../config.ts";
import { controlDb, controlSchema } from "../db/index.ts";
import * as z from "zod";
import { backup, restore } from "./backup.ts";
import { backupRun, backupStatus, restoreOffsite } from "./backup-routine.ts";
import { AdminError, defaultDatabaseUrl, errorText } from "./context.ts";
import {
  addSchool,
  doctor,
  install,
  listFeedback,
  listIncidents,
  migrate,
  pruneFiles,
  revokeSessions,
  setup,
  upgrade,
} from "./lifecycle.ts";
import { addPrincipal, grantPrincipal, setLeavingDate, setPersonDisabled } from "./people.ts";

type Values = Record<string, string | boolean | undefined>;
const str = (v: Values, flag: string) => (typeof v[flag] === "string" ? v[flag] : undefined);
function need(v: Values, flag: string) {
  const value = str(v, flag);
  if (!value) throw new AdminError("missing_option", `--${flag} is required.`, "school-os --help");
  return value;
}

/** Every command: its usage line, what it does, one runnable example, and how it runs. */
const COMMANDS: Record<
  string,
  {
    usage: string;
    summary: string;
    example: string;
    run: (v: Values) => Promise<Result>;
    /** Changes nothing, so a retry just runs again and its result (people's data) isn't kept. */
    read?: true;
  }
> = {
  install: {
    usage: "",
    summary: "Create and migrate the control database.",
    example: "school-os install",
    run: () => install(),
  },
  doctor: {
    usage: "",
    summary: "Check every database and file store, and say what to do if one is unhealthy.",
    example: "school-os doctor --json",
    run: () => doctor(),
    read: true,
  },
  "add-school": {
    usage: "--id --hostname --name [--database-url]",
    summary: "Create, migrate and register a school database.",
    example: 'school-os add-school --id oak --hostname oak.example.org --name "Oak School"',
    run: (v) => {
      const id = need(v, "id");
      return addSchool({
        id,
        hostname: need(v, "hostname"),
        name: need(v, "name"),
        databaseUrl: str(v, "database-url") ?? defaultDatabaseUrl(id),
      });
    },
  },
  migrate: {
    usage: "",
    summary: "Migrate every school database.",
    example: "school-os migrate --json",
    run: () => migrate(),
  },
  backup: {
    usage: "[--school] [--dir backups]",
    summary: "Dump each school's data and file manifest to JSON.",
    example: "school-os backup --school oak --dir backups",
    run: (v) => backup({ school: str(v, "school"), dir: str(v, "dir") ?? "backups" }),
  },
  "backup-run": {
    usage: "[--dir backups]",
    summary:
      "Do what backups need now: back up, copy off the server, test a restore, and email the host about problems.",
    example: "school-os backup-run --dir /backups --json",
    run: (v) => backupRun({ dir: str(v, "dir") ?? "backups" }),
  },
  "backup-status": {
    usage: "[--dir backups]",
    summary: "Say when backups last worked, and fail if anything is wrong with them.",
    example: "school-os backup-status --dir /backups --json",
    run: (v) => backupStatus({ dir: str(v, "dir") ?? "backups" }),
    read: true,
  },
  "restore-offsite": {
    usage: "[--school] [--snapshot latest] [--dir backups] --yes",
    summary: "Bring schools back from the off-server copy, onto an empty server too.",
    example: "school-os restore-offsite --dir /backups --yes",
    run: (v) =>
      restoreOffsite({
        dir: str(v, "dir") ?? "backups",
        school: str(v, "school"),
        snapshot: str(v, "snapshot"),
        yes: v["yes"] === true,
      }),
  },
  export: {
    usage: "--school [--dir exports]",
    summary: "Write a copy of one school's data for the school to keep or move elsewhere.",
    example: "school-os export --school oak --dir exports",
    run: (v) =>
      backup({ school: need(v, "school"), dir: str(v, "dir") ?? "exports", reason: "export" }),
  },
  restore: {
    usage: "--file --yes",
    summary: "Replace a school's data with a backup.",
    example: "school-os restore --file backups/oak-2026-01-01T00-00-00.000Z.json --yes",
    run: (v) => restore({ file: need(v, "file"), yes: v["yes"] === true }),
  },
  upgrade: {
    usage: "[--dir backups]",
    summary: "Back up, migrate, and roll back on failure.",
    example: "school-os upgrade --json",
    run: (v) => upgrade({ dir: str(v, "dir") ?? "backups" }),
  },
  "revoke-sessions": {
    usage: "[--school]",
    summary: "Invalidate every session, key and calendar feed link (incident).",
    example: "school-os revoke-sessions --json",
    run: (v) => revokeSessions({ school: str(v, "school") }),
  },
  "prune-files": {
    usage: "[--school] [--grace-hours 24]",
    summary: "Delete stored files no record links, once older than the grace window.",
    example: "school-os prune-files --grace-hours 24 --json",
    run: (v) =>
      pruneFiles({ school: str(v, "school"), graceHours: Number(str(v, "grace-hours") ?? "24") }),
  },
  "add-principal": {
    usage: "--school --email --given-name --family-name",
    summary: "Add a school's first Principal, who signs in with this email.",
    example:
      "school-os add-principal --school oak --email head@oak.example.org --given-name Sara --family-name Haddad",
    run: (v) =>
      addPrincipal({
        school: need(v, "school"),
        email: need(v, "email"),
        givenName: need(v, "given-name"),
        familyName: need(v, "family-name"),
      }),
  },
  setup: {
    usage: "--school --file",
    summary:
      "Set a school's time zone, grading periods, staff, classes and enrolments from a JSON file.",
    example: "school-os setup --school oak --file setup.json",
    run: (v) => setup({ school: need(v, "school"), file: need(v, "file") }),
  },
  feedback: {
    usage: "--school [--anonymized]",
    summary:
      "List a school's feedback-button notes, newest first; --anonymized cuts who sent them and every name (logged).",
    example: "school-os feedback --school oak --anonymized --json",
    run: (v) => listFeedback({ school: need(v, "school"), anonymized: v["anonymized"] === true }),
    read: true,
  },
  incidents: {
    usage: "--school [--ref] [--limit 50]",
    summary: "List a school's unexpected errors, newest first, or the one with a code (logged).",
    example: "school-os incidents --school oak --ref ERR-7K2M9X --json",
    run: (v) =>
      listIncidents({ school: need(v, "school"), ref: str(v, "ref"), limit: str(v, "limit") }),
    read: true,
  },
  "admin grant-principal": {
    usage: "--school --person --reason",
    summary: "Give a locked-out person Principal access (logged).",
    example: 'school-os admin grant-principal --school oak --person p-1 --reason "ticket 42"',
    run: (v) =>
      grantPrincipal({
        school: need(v, "school"),
        person: need(v, "person"),
        reason: need(v, "reason"),
      }),
  },
  "admin disable-person": {
    usage: "--school --person --reason",
    summary: "Lock out a person who left: no sign-in, sessions end, records stay (logged).",
    example: 'school-os admin disable-person --school oak --person p-1 --reason "left in June"',
    run: (v) =>
      setPersonDisabled({
        school: need(v, "school"),
        person: need(v, "person"),
        reason: need(v, "reason"),
        disabled: true,
      }),
  },
  "admin set-leaving-date": {
    usage: "--school --person --on --reason",
    summary: "The day a student leaves: no news to them or through them from then (logged).",
    example:
      'school-os admin set-leaving-date --school oak --person p-1 --on 2027-06-30 --reason "moving"',
    run: (v) =>
      setLeavingDate({
        school: need(v, "school"),
        person: need(v, "person"),
        on: need(v, "on"),
        reason: need(v, "reason"),
      }),
  },
  "admin enable-person": {
    usage: "--school --person --reason",
    summary: "Let a person back: sign-in works again and a leaving date is cleared (logged).",
    example: 'school-os admin enable-person --school oak --person p-1 --reason "returned"',
    run: (v) =>
      setPersonDisabled({
        school: need(v, "school"),
        person: need(v, "person"),
        reason: need(v, "reason"),
        disabled: false,
      }),
  },
};

const commandHelp = (name: string, c: (typeof COMMANDS)[string]) => {
  return `  ${`${name} ${c.usage}`.trim()}\n      ${c.summary}\n      ${c.example}`;
};

const USAGE = `school-os <command> [options] [--json] [--idempotency-key <key>] [--wait]

${Object.entries(COMMANDS)
  .map(([name, c]) => commandHelp(name, c))
  .join("\n")}

Every command finishes before it returns, so --wait is accepted and changes nothing.
--idempotency-key: a retry with the same key prints the first run's result and runs nothing.
Exit codes: 0 done, 1 failed (see reason), 2 bad usage.`;

const StoredResult = z.looseObject({ message: z.string() });
type Result = z.infer<typeof StoredResult>;

/** Runs `run` once per key: a retry returns the stored result (ADR 0008). */
const OUTPUT_FLAGS = new Set(["json", "wait", "help", "idempotency-key"]);
/** How long `admin_run` keeps a run (docs/privacy.md, Retention). */
const ADMIN_RUN_KEPT_FOR = "30 days";

/**
 * What a retry must repeat to reuse its idempotency key: the command and its options, without the
 * output flags, and every value only as a keyed hash: options carry emails, names and database
 * passwords, and the server's secret keeps anyone with the table from guessing an email back.
 */
export function runIdentity(command: string, values: Record<string, unknown>) {
  const options = Object.entries(values)
    .filter(([name, value]) => value !== undefined && !OUTPUT_FLAGS.has(name))
    .toSorted(([a], [b]) => a.localeCompare(b))
    // Without BETTER_AUTH_SECRET (development) the key is empty: still a hash, just unkeyed.
    .map(
      ([name, value]) =>
        `--${name}=hmac:${createHmac("sha256", config.BETTER_AUTH_SECRET ?? "")
          .update(String(value))
          .digest("hex")}`,
    );
  return [command, ...options].join(" ");
}

/** The placeholder result of a run that claimed its key and has not finished. */
const IN_PROGRESS = { inProgress: true };

async function once(key: string | undefined, command: string, run: () => Promise<Result>) {
  if (!key) return run();
  const table = controlSchema.adminRun;
  await controlDb.delete(table).where(lt(table.at, sql`now() - ${ADMIN_RUN_KEPT_FOR}::interval`));
  // Claim the key first, so two runs started together can't both run the command.
  const [claimed] = await controlDb
    .insert(table)
    .values({ key, command, result: IN_PROGRESS })
    .onConflictDoNothing()
    .returning({ key: table.key });
  if (!claimed) {
    const [done] = await controlDb.select().from(table).where(eq(table.key, key));
    if (done && done.command !== command) {
      throw new AdminError(
        "idempotency_key_reused",
        `Key ${key} was already used for \`${done.command}\`.`,
        "Use a new --idempotency-key for a different command.",
      );
    }
    const stored = StoredResult.safeParse(done?.result);
    if (!stored.success) {
      throw new AdminError(
        "idempotency_key_in_progress",
        `A run with key ${key} has not finished yet.`,
        "Wait for it, then retry with the same key. If that run crashed, use a new key.",
      );
    }
    return stored.data;
  }
  let result: Result;
  try {
    result = await run();
  } catch (error) {
    // A failed run stored nothing before either: free the key so a retry runs again.
    await controlDb.delete(table).where(eq(table.key, key));
    throw error;
  }
  await controlDb.update(table).set({ result }).where(eq(table.key, key));
  return result;
}

/** Runs one command line and returns the exit code. */
export async function main(argv: string[], print: (line: string) => void = console.log) {
  let json = argv.includes("--json");
  try {
    const { values, positionals } = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        json: { type: "boolean" },
        yes: { type: "boolean" },
        help: { type: "boolean" },
        wait: { type: "boolean" },
        anonymized: { type: "boolean" },
        "idempotency-key": { type: "string" },
        school: { type: "string" },
        dir: { type: "string" },
        file: { type: "string" },
        snapshot: { type: "string" },
        id: { type: "string" },
        hostname: { type: "string" },
        name: { type: "string" },
        "database-url": { type: "string" },
        person: { type: "string" },
        on: { type: "string" },
        email: { type: "string" },
        "given-name": { type: "string" },
        "family-name": { type: "string" },
        reason: { type: "string" },
        ref: { type: "string" },
        limit: { type: "string" },
        "grace-hours": { type: "string" },
      },
    });
    json = values.json ?? false;
    const command = positionals.join(" ");
    if (!command) {
      print(USAGE);
      return values.help ? 0 : 2;
    }
    const cmd = COMMANDS[command];
    if (!cmd) {
      throw new AdminError("unknown_command", `Unknown command: ${command}.`, "school-os --help");
    }
    if (values.help) {
      print(commandHelp(command, cmd));
      return 0;
    }
    const { message, ...data } = await once(
      cmd.read ? undefined : values["idempotency-key"],
      runIdentity(command, values),
      () => cmd.run(values),
    );
    print(json ? JSON.stringify(data) : message);
    return 0;
  } catch (error) {
    const e =
      error instanceof AdminError
        ? error
        : new AdminError("failed", errorText(error), "school-os --help");
    print(
      json
        ? JSON.stringify({ reason: e.reason, message: e.message, next: e.next })
        : `${e.message}\nNext: ${e.next}`,
    );
    return e.reason === "missing_option" || e.reason === "unknown_command" ? 2 : 1;
  }
}

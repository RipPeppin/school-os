// `pnpm load`: the school-day load baseline (issue 443). Seeds the fake school into its own databases on
// the shared PostgreSQL (`pnpm db:up`), tops it up to 290 students, then runs four scenarios on fresh servers.
// The classroom burst, palette search, morning rush and outage reconnect exercise the school’s pool.
// It prints p50/p95 read and write latency, errors, the server and PostgreSQL's peak memory and the
// most connections the school's database held, and exits 1 when a scenario breaks the 2 GB budget, gets
// an error or saves a resent change twice. --schools runs the hosted workloads with a 4 GiB budget.
// See docs/development.md#load-tests.
import { execFile, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { parseArgs, promisify } from "node:util";
import { generateDataset, TODAY } from "@school-os/fake-data";
import { Client } from "pg";

const serverDir = fileURLToPath(new URL("./", import.meta.url));
const { values: flags } = parseArgs({
  options: { schools: { type: "string", default: "1" } },
});
const schoolCount = Number(flags.schools);
if (!Number.isSafeInteger(schoolCount) || schoolCount < 1 || schoolCount > 12)
  throw new Error("load: --schools must be a whole number from 1 to 12.");
const multiSchool = schoolCount > 1;
/** Combined app and PostgreSQL budget for the single-school and hosted runs. */
const BUDGET_MIB = multiSchool ? 4096 : 2048;
/** Copies of each fake student, capped at 150 total per school in hosted runs. */
const COPIES = multiSchool ? 2 : 4;
const RUSH_PEOPLE = 250;
const RUSH_WINDOW_MS = 30_000;
const BURST_STUDENTS = 30;
/** The container `pnpm db:up` starts; its memory is PostgreSQL's (all databases on it, not only this school). */
const PG_CONTAINER = "school-os-pg";

const base = new URL(
  process.env["CONTROL_DATABASE_URL"] ??
    "postgres://postgres:postgres@localhost:5432/school_os_control",
);
const dbUrl = (name: string) => Object.assign(new URL(base), { pathname: `/${name}` }).href;
const SCHOOL_DB = "school_os_load";
// Distinct loopback hosts exercise normal hostname-based routing without requiring DNS.
const targets = Array.from({ length: schoolCount }, (_, i) => ({
  name: i === 0 ? SCHOOL_DB : `${SCHOOL_DB}_${i + 1}`,
  host: multiSchool ? `127.0.0.${i + 1}` : "localhost",
  id: multiSchool ? `school-load-${i + 1}` : undefined,
}));
const targetAt = (server: string, { host }: (typeof targets)[number]) =>
  Object.assign(new URL(server), { hostname: host }).origin;
/** The harness's own connections, left out of the school's connection count. */
const HARNESS = "school-os-load";
const env = {
  ...process.env,
  NODE_ENV: "development",
  MAX_SCHOOL_POOLS: process.env["MAX_SCHOOL_POOLS"] ?? String(Math.max(7, schoolCount)),
  CONTROL_DATABASE_URL: dbUrl(`${SCHOOL_DB}_control`),
  CLOCK_START: "2026-12-09T15:00:00Z",
};

// --- Seed ------------------------------------------------------------------------------------------

const data = generateDataset();
// Fresh each run: another branch may have migrated them differently, and seeding would then fail.
const admin = new Client({ connectionString: dbUrl("postgres"), application_name: HARNESS });
await admin.connect();
// One run at a time on the shared server: a second run would drop the first one's databases. The
// lock ends with this connection, which stays open until the process exits.
admin.on("error", () => {});
const [lock] = (await admin.query<{ ok: boolean }>("select pg_try_advisory_lock(443443) as ok"))
  .rows;
if (!lock?.ok) {
  process.stderr.write("load: another `pnpm load` is running on this PostgreSQL. Wait for it.\n");
  process.exit(1);
}
await admin.query(`drop database if exists "${SCHOOL_DB}_control" with (force)`);
const seedTarget = `
  import { seed } from "./src/db/seed.ts";
  import { closeAll } from "./src/db/index.ts";
  const [schoolId] = process.argv.slice(1);
  await seed(schoolId ? { schoolId } : undefined);
  await closeAll();
`;
async function seedSchool({ name, host, id }: (typeof targets)[number]) {
  await admin.query(`drop database if exists "${name}" with (force)`);
  const seeded = spawnSync(process.execPath, ["--input-type=module", "-e", seedTarget, id ?? ""], {
    cwd: serverDir,
    env: { ...env, SEED_HOSTNAME: host, SEED_DATABASE_URL: dbUrl(name) },
    stdio: ["ignore", "ignore", "inherit"],
  });
  if (seeded.status !== 0)
    throw new Error(`load: couldn't seed ${name}. Is PostgreSQL up? Run pnpm db:up.`);
  const client = new Client({ connectionString: dbUrl(name), application_name: HARNESS });
  await client.connect();
  try {
    // Copies of each student, in the same classes, so classes and the school reach real sizes.
    await client.query(
      `insert into person (id, school_id, given_name, family_name, roles, grade_level)
       select p.id || '-load' || g, p.school_id, p.given_name, 'Copy ' || g, p.roles, p.grade_level
       from person p, generate_series(1, $1::int) g where 'student' = any(p.roles)
       order by g, p.id
       limit case when $2 then greatest(0, 150 - (select count(*) from person where 'student' = any(roles))) end`,
      [COPIES, multiSchool],
    );
    await client.query(
      `insert into section_member (section_id, person_id, kind, starts_on, ends_on)
       select m.section_id, c.id, m.kind, m.starts_on, m.ends_on
       from section_member m cross join generate_series(1, $1::int) g
       join person c on c.id = m.person_id || '-load' || g where m.kind = 'student'`,
      [COPIES],
    );
  } finally {
    await client.end();
  }
}
for (const target of targets) {
  await seedSchool(target);
}
const school = new Client({ connectionString: dbUrl(SCHOOL_DB), application_name: HARNESS });
await school.connect();
const ids = async (sql: string, params: unknown[] = []) =>
  (await school.query<{ id: string }>(sql, params)).rows.map((r) => r.id);
const students = await ids(
  `select id from person where 'student' = any(roles) and not disabled order by id`,
);
const isStudent = new Set(students);
const addDays = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
const staff = data.people
  .filter((p) => p.roles.includes("teacher") || p.roles.includes("admin"))
  .map((p) => p.id);

// --- Measuring --------------------------------------------------------------------------------------

type Sample = { server: string; kind: "read" | "write"; path: string; ms: number; status: number };
let samples: Sample[] = [];

/** One oRPC call as the browser makes it: POST /rpc/<path>, timed. */
async function call(
  server: string,
  cookie: string,
  path: string,
  input: unknown,
  { kind = "read", key }: { kind?: Sample["kind"]; key?: string } = {},
) {
  const started = performance.now();
  let status = 0; // 0: no answer at all
  try {
    const res = await fetch(`${server}/rpc/${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie,
        ...(key && { "idempotency-key": key }),
      },
      body: JSON.stringify({ json: input }),
    });
    status = res.status;
    await res.arrayBuffer(); // the whole answer, so the time includes it
  } catch {
    // Counted as an error below.
  }
  samples.push({ server, kind, path, ms: performance.now() - started, status });
}

async function signIn(server: string, personId: string, measure: boolean) {
  const started = performance.now();
  const res = await fetch(`${server}/auth/dev/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ personId }),
  }).catch(() => undefined);
  if (measure || res?.status !== 200)
    samples.push({
      server,
      kind: "write",
      path: "sign-in",
      ms: performance.now() - started,
      status: res?.status ?? 0,
    });
  if (res?.status !== 200 && !measure)
    throw new Error(`load: couldn't sign in as ${personId} at ${new URL(server).hostname}.`);
  return (res?.headers.getSetCookie() ?? []).map((c) => c.split(";")[0]).join("; ");
}

/** The reads a home screen makes when it opens (modules/home/src/pages). */
const openHome = (server: string, cookie: string, personId: string) =>
  isStudent.has(personId)
    ? Promise.all([
        call(server, cookie, "core/me", undefined),
        call(server, cookie, "assignments/todo", { studentId: personId }),
        call(server, cookie, "gradebook/studentGrades", { studentId: personId }),
        call(server, cookie, "announcements/list", { studentId: personId }),
        call(server, cookie, "calendar/events", {
          from: TODAY,
          to: addDays(TODAY, 21),
          studentId: personId,
        }),
      ])
    : Promise.all([
        call(server, cookie, "core/me", undefined),
        call(server, cookie, "core/sections", {}),
        call(server, cookie, "announcements/list", {}),
        call(server, cookie, "calendar/events", { from: TODAY, to: addDays(TODAY, 14) }),
      ]);

/** Nearest-rank percentile; null when there are no samples. */
function percentile(values: number[], p: number) {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? null;
}

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer().once("error", reject);
    probe.listen(0, () => {
      const address = probe.address();
      probe.close(() => resolve(typeof address === "object" && address ? address.port : 0));
    });
  });

/** "153.2MiB / 7.6GiB" → 153.2 */
const mib = (usage: string) => {
  const [, n = "", unit = ""] = /^([\d.]+)\s*([KMG]i?B|B)/.exec(usage) ?? [];
  const scale: Record<string, number> = { B: 1 / 2 ** 20, KiB: 1 / 1024, MiB: 1, GiB: 1024 };
  return Number(n) * (scale[unit] ?? Number.NaN);
};

/** Samples PostgreSQL's memory and the school's connections until `stop`, keeping the peaks. */
async function watchDatabase() {
  // Its own connection, so polling never overlaps the scenario's own queries on `school`.
  const watcher = new Client({ connectionString: dbUrl(SCHOOL_DB), application_name: HARNESS });
  await watcher.connect();
  const done = new AbortController();
  const peak = { dbMiB: null as number | null, connections: 0 };
  const docker = (async () => {
    while (!done.signal.aborted) {
      const out = await promisify(execFile)("docker", [
        "stats",
        "--no-stream",
        "--format",
        "{{.MemUsage}}",
        PG_CONTAINER,
      ]).catch(() => undefined);
      // No Docker (a PostgreSQL service in CI, say): memory stays unknown.
      if (!out) return;
      const used = mib(out.stdout.trim());
      if (!Number.isNaN(used)) peak.dbMiB = Math.max(peak.dbMiB ?? 0, used);
    }
  })();
  const connections = (async () => {
    while (!done.signal.aborted) {
      const { rows } = await watcher.query<{ n: number }>(
        "select count(*)::int as n from pg_stat_activity where datname = any($1::text[]) and application_name <> $2",
        [targets.map(({ name }) => name), HARNESS],
      );
      peak.connections = Math.max(peak.connections, rows[0]?.n ?? 0);
      await new Promise((r) => setTimeout(r, 50));
    }
  })();
  return async () => {
    done.abort();
    await Promise.all([docker, connections]);
    await watcher.end();
    return peak;
  };
}

/** Starts the server on a free port; `peakMiB()` asks it for its peak resident memory so far. */
async function startServer() {
  const port = await freePort();
  // Answers the harness with process.resourceUsage().maxRSS (KiB), on every platform.
  const reportPeak = `process.on("message", () => process.send(process.resourceUsage().maxRSS));`;
  const child: ChildProcess = spawn(
    process.execPath,
    [
      `--import=${new URL("../../scripts/exit-with-parent.mjs", import.meta.url).href}`,
      `--import=data:text/javascript,${encodeURIComponent(reportPeak)}`,
      "src/main.ts",
    ],
    {
      cwd: serverDir,
      env: { ...env, PORT: String(port) },
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    },
  );
  const url = `http://localhost:${port}`;
  const deadline = Date.now() + 60_000;
  while ((await fetch(`${url}/health`).catch(() => undefined))?.status !== 200) {
    if (Date.now() > deadline || child.exitCode !== null)
      throw new Error("load: the server didn't start.");
    await new Promise((r) => setTimeout(r, 250));
  }
  const peakMiB = () =>
    new Promise<number>((resolve) => {
      child.once("message", (kib) => resolve(Number(kib) / 1024));
      child.send("peak");
    });
  // Waits for it to exit, so its connections don't count in the next scenario.
  const stop = () =>
    new Promise((resolve) => {
      child.once("exit", resolve);
      child.kill();
    });
  return { url, peakMiB, stop };
}

type Row = {
  scenario: string;
  requests: number;
  readP50: number | null;
  readP95: number | null;
  writeP50: number | null;
  writeP95: number | null;
  errorRate: number;
  serverErrors: number;
  peerSchools: { requests: number; failed: number; readP95: number | null } | undefined;
  appMiB: number;
  dbMiB: number | null;
  connections: number;
  problems: string[];
};

async function scenario(
  name: string,
  prepare: (server: string) => Promise<(server: string) => Promise<string[]>>,
  busySchool?: (typeof targets)[number],
): Promise<Row> {
  process.stderr.write(`load: ${name}\n`);
  const server = await startServer();
  try {
    samples = [];
    const stop = await watchDatabase();
    let problems: string[];
    let peak: Awaited<ReturnType<typeof stop>>;
    try {
      const run = await prepare(server.url);
      problems = await run(server.url);
    } catch (error) {
      problems = [error instanceof Error ? error.message : String(error)];
    } finally {
      peak = await stop();
    }
    const appMiB = await server.peakMiB();
    const reads = samples.filter((s) => s.kind === "read").map((s) => s.ms);
    const writes = samples.filter((s) => s.kind === "write").map((s) => s.ms);
    const failures = samples.filter((s) => s.status < 200 || s.status > 299);
    const failed = failures.length;
    const busyUrl = busySchool && targetAt(server.url, busySchool);
    const peers = busyUrl && samples.filter((sample) => sample.server !== busyUrl);
    const serverErrors = failures.filter((s) => s.status >= 500 || s.status === 0).length;
    const byStatus = new Map<string, number>();
    for (const { server: failedUrl, status, path } of failures) {
      const label = `${status || "no answer"} on ${path}${multiSchool ? ` at ${new URL(failedUrl).hostname}` : ""}`;
      byStatus.set(label, (byStatus.get(label) ?? 0) + 1);
    }
    if (failed)
      problems.push(
        `${failed} calls failed (${[...byStatus].map(([status, n]) => `${n}× ${status}`).join(", ")})`,
      );
    if (appMiB + (peak.dbMiB ?? 0) > BUDGET_MIB) problems.push(`over the ${BUDGET_MIB} MiB budget`);
    return {
      scenario: name,
      requests: samples.length,
      readP50: percentile(reads, 50),
      readP95: percentile(reads, 95),
      writeP50: percentile(writes, 50),
      writeP95: percentile(writes, 95),
      errorRate: samples.length ? failed / samples.length : 0,
      serverErrors,
      peerSchools: peers
        ? {
            requests: peers.length,
            failed: failures.filter((sample) => sample.server !== busyUrl).length,
            readP95: percentile(
              peers.filter((sample) => sample.kind === "read").map((sample) => sample.ms),
              95,
            ),
          }
        : undefined,
      appMiB,
      dbMiB: peak.dbMiB,
      connections: peak.connections,
      problems,
    };
  } finally {
    await server.stop();
  }
}

// --- Scenarios -------------------------------------------------------------------------------------

// Classroom burst: 30 signed-in students open their home screen and the same assignment at once.
const [burstSection = ""] = await ids(
  `select section_id as id from section_member where kind = 'student'
   group by section_id having count(*) >= $1
   order by case when $2 then count(*) end desc, section_id limit 1`,
  [multiSchool ? 1 : BURST_STUDENTS, multiSchool],
);
const burstAssignment = data.lineItems.find(
  (l) => l.sectionId === burstSection && l.source === "assignments" && l.assignedAt <= TODAY,
);
if (!burstAssignment) throw new Error(`load: no assignment in ${burstSection}.`);
const burstStudents = await ids(
  `select person_id as id from section_member where section_id = $1 and kind = 'student'
   order by person_id limit $2`,
  [burstSection, BURST_STUDENTS],
);

const burst = await scenario("classroom burst", async (server) => {
  const classrooms: { url: string; cookies: string[] }[] = [];
  for (const target of targets) {
    const url = targetAt(server, target);
    // A failed sign-in ends setup only after the other sign-ins have finished being counted.
    const signedIn = await Promise.allSettled(burstStudents.map((id) => signIn(url, id, false)));
    const cookies = signedIn.map((result) => {
      if (result.status === "rejected") throw result.reason;
      return result.value;
    });
    classrooms.push({ url, cookies });
  }
  return async () => {
    await Promise.all(
      classrooms.flatMap(({ url, cookies }) =>
        burstStudents.map((id, i) => {
          const cookie = cookies[i] ?? "";
          return Promise.all([
            openHome(url, cookie, id),
            call(url, cookie, "assignments/get", { assignmentId: burstAssignment.id }),
          ]);
        }),
      ),
    );
    return [];
  };
});

// Mix family-safe material lookup with staff questions on the same eight connections.
// A new server per scenario keeps the first-use cost in this burst.
const palette = multiSchool
  ? undefined
  : await scenario("palette search", async (server) => {
      const questions = [
        ["core/find", "Geometry"],
        ["core/find", "type:document proof"],
        ["core/find", "الصف ٨"],
        ["core/answer", "Who teaches Geometry?"],
        ["core/answer", "من يدرس العلوم الصف ٨؟"],
        ["core/answer", "What did we decide about the courtyard?"],
      ] as const;
      const people = [...new Set([...staff, ...burstStudents])].slice(0, BURST_STUDENTS);
      const cookies = await Promise.all(people.map((id) => signIn(server, id, false)));
      return async () => {
        await Promise.all(
          cookies.map((cookie, i) => {
            const [path, query] = questions[i % questions.length] ?? questions[0];
            return call(server, cookie, path, { query });
          }),
        );
        return [];
      };
    });

// Morning rush: 250 staff and students arrive over 30 seconds, each signing in and opening home.
const rushPeople = [...staff, ...students].slice(0, RUSH_PEOPLE);
async function arrive(server: string, people: string[], windowMs: number) {
  await Promise.all(
    people.map(async (id, i) => {
      await new Promise((r) => setTimeout(r, (i * windowMs) / people.length));
      const cookie = await signIn(server, id, true);
      // A failed sign-in is counted once, not again as five refused reads.
      if (cookie) await openHome(server, cookie, id);
    }),
  );
}
const rush = await scenario("morning rush", async () => async (server) => {
  await Promise.all(
    targets.map((target) => arrive(targetAt(server, target), rushPeople, RUSH_WINDOW_MS)),
  );
  return [];
});

const isolation = multiSchool
  ? await scenario(
      "one very busy school",
      async () => async (server) => {
        await Promise.all(
          targets.map((target, i) =>
            arrive(
              targetAt(server, target),
              i === 0 ? rushPeople : rushPeople.slice(0, 12),
              i === 0 ? RUSH_WINDOW_MS / 6 : RUSH_WINDOW_MS,
            ),
          ),
        );
        return [];
      },
      targets[0],
    )
  : undefined;

// Outage reconnect: every teacher's device comes back with a queue of attendance, results and a
// message, drains it in order (offline-queue.ts), then resends all of it at once as if every answer
// was lost. Each change carries its idempotency key, so each must be saved once.
const run = Date.now().toString(36);
type Queued = { path: string; input: unknown; key: string };
const teacherQueues = data.people
  .filter((p) => p.roles.includes("teacher"))
  .map((teacher) => {
    const queue: Queued[] = [];
    const add = (path: string, input: unknown) =>
      queue.push({ path, input, key: `load-${run}-${teacher.id}-${queue.length}` });
    // The students on today's register, less the teacher's own children, whom they may not mark.
    const ownChildren = new Set(
      data.guardianships.filter((g) => g.guardianId === teacher.id).map((g) => g.studentId),
    );
    const onRegister = (sectionId: string) =>
      data.enrolments
        .filter(
          (e) =>
            e.sectionId === sectionId &&
            e.startsOn <= TODAY &&
            (!e.endsOn || e.endsOn >= TODAY) &&
            !ownChildren.has(e.studentId),
        )
        .map((e) => e.studentId);
    for (const section of data.sections.filter((s) => s.teacherIds.includes(teacher.id))) {
      const register = onRegister(section.id);
      add("attendance/take", {
        sectionId: section.id,
        date: TODAY,
        entries: register.map((studentId, i) => ({
          studentId,
          status: i % 7 === 0 ? "absent" : "present",
        })),
      });
      const item = data.lineItems.find(
        (l) => l.sectionId === section.id && l.source === "assignments",
      );
      if (item)
        for (const studentId of register)
          add("gradebook/setResult", { lineItemId: item.id, studentId, score: 1 });
    }
    const thread = data.threads.find((t) => t.participantIds.includes(teacher.id));
    if (thread)
      add("messaging/send", { threadId: thread.id, body: `load ${run} from ${teacher.id}` });
    return { teacher: teacher.id, queue };
  })
  .filter((d) => d.queue.length > 0);
const messagesSent = teacherQueues.filter((d) =>
  d.queue.some((q) => q.path === "messaging/send"),
).length;

const outage = multiSchool
  ? undefined
  : await scenario("outage reconnect", async (server) => {
      const devices = await Promise.all(
        teacherQueues.map(async (d) => ({ ...d, cookie: await signIn(server, d.teacher, false) })),
      );
      return async () => {
        const send = (cookie: string, q: Queued) =>
          call(server, cookie, q.path, q.input, { kind: "write", key: q.key });
        await Promise.all(
          devices.map(async (d) => {
            for (const q of d.queue) await send(d.cookie, q);
          }),
        );
        await Promise.all(devices.flatMap((d) => d.queue.map((q) => send(d.cookie, q))));
        const count = async (sql: string, params: unknown[] = []) =>
          (await school.query<{ n: number }>(sql, params)).rows[0]?.n ?? 0;
        const problems: string[] = [];
        const twiceMarked = await count(
          `select count(*)::int as n from (select 1 from attendance_mark where date = $1
       group by student_id, section_id, date having count(*) > 1) d`,
          [TODAY],
        );
        const twiceScored = await count(
          `select count(*)::int as n from (select 1 from result
       group by line_item_id, student_id having count(*) > 1) d`,
        );
        const messages = await count(`select count(*)::int as n from message where body like $1`, [
          `load ${run} %`,
        ]);
        if (twiceMarked) problems.push(`${twiceMarked} students marked twice`);
        if (twiceScored) problems.push(`${twiceScored} results saved twice`);
        if (messages !== messagesSent)
          problems.push(`${messages} messages saved for ${messagesSent} sent`);
        return problems;
      };
    });

await school.end();

// --- Report ----------------------------------------------------------------------------------------

const ms = (v: number | null) => (v === null ? "-" : `${Math.round(v)} ms`);
const rows = [burst, palette, rush, isolation, outage].filter((row) => row !== undefined);
if (multiSchool)
  process.stdout.write(`Across ${schoolCount} schools, ${students.length} students per school.\n`);
process.stdout.write(
  [
    "| Scenario | Requests | Read p50 / p95 | Write p50 / p95 | Errors | Server peak | PostgreSQL peak | School connections | Result |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((r) =>
      [
        r.scenario,
        r.requests,
        `${ms(r.readP50)} / ${ms(r.readP95)}`,
        `${ms(r.writeP50)} / ${ms(r.writeP95)}`,
        `${(r.errorRate * 100).toFixed(1)}% (${r.serverErrors} 5xx)`,
        `${Math.round(r.appMiB)} MiB`,
        r.dbMiB === null ? "unknown (no Docker)" : `${Math.round(r.dbMiB)} MiB`,
        r.connections,
        r.problems.length ? `FAIL: ${r.problems.join("; ")}` : "pass",
      ]
        .join(" | ")
        .replace(/^/, "| ")
        .concat(" |"),
    ),
  ].join("\n") + "\n",
);
if (isolation?.peerSchools) {
  const { requests, failed, readP95 } = isolation.peerSchools;
  process.stdout.write(
    `Other schools during the busy-school run: ${failed} failed of ${requests} calls, read p95 ${ms(readP95)}.\n`,
  );
}
process.exit(rows.some((r) => r.problems.length) ? 1 : 0);

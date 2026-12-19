// Opt-in Staff Hub performance and integrity check. Each run owns its databases, never the
// developer's school. Use the real authenticated RPC boundary, including JSON serialization.
import { strict as assert } from "node:assert";
import { Client } from "pg";
import { DEMO } from "@school-os/fake-data";
import { PersonId, type HubSend } from "@school-os/contract";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./src/test-databases.ts";

process.env["CONTROL_DATABASE_URL"] ??=
  "postgres://postgres:postgres@localhost:5432/school_os_control";
const databases = suiteDatabases("load_staff");
process.env["CONTROL_DATABASE_URL"] = databases.url("control");
const url = databases.url("school");
const { closeAll } = await import("./src/db/index.ts");
const { setNow } = await import("./src/clock.ts");
setNow(FAKE_SCHOOL_NOW);
const { app } = await import("./src/app.ts");
const { seed } = await import("./src/db/seed.ts");
const as = serverAs(() => app);
const teacher = as(DEMO.teacher).staffHub;
const colleague = PersonId.parse("staff-science");
const sql = new Client({ connectionString: url });
let peak = 0;
const print = (value: string) => process.stdout.write(value + "\n");

async function measure(name: string, run: () => Promise<unknown>, samples = 16, budgetMs = 500) {
  const values: number[] = [];
  let bytes = 0;
  const cpu = process.cpuUsage();
  async function sample() {
    const start = performance.now();
    const result = await run();
    values.push(performance.now() - start);
    bytes += Buffer.byteLength(JSON.stringify(result));
    peak = Math.max(peak, process.memoryUsage.rss());
    if (values.length < samples) await sample();
  }
  await sample();
  const used = process.cpuUsage(cpu);
  values.sort((a, b) => a - b);
  const ms = (quantile: number) => Math.round(values[Math.ceil(samples * quantile) - 1] ?? 0);
  const p95 = ms(0.95);
  print(
    JSON.stringify({
      name,
      samples,
      p50: ms(0.5),
      p95,
      budgetMs,
      bytes: Math.round(bytes / samples),
      cpuMs: Math.round((used.user + used.system) / 1000),
      peakMiB: Math.round(peak / 1048576),
    }),
  );
  // Opt in on an idle host. Other checkouts use the same PostgreSQL container.
  if (process.argv.includes("--budget")) {
    assert(p95 <= budgetMs, `${name} p95 ${p95} ms exceeded ${budgetMs} ms`);
    assert(bytes / samples < 128 * 1024, `${name} returned more than 128 KiB per sample`);
  }
}

async function grow(school: string, pupils: number, previous: number, total: number) {
  // One member of teaching staff per ten students for synthetic growth. Keep the full demo roster.
  await sql.query(
    `insert into person (id,school_id,given_name,family_name,roles)
    select 'generated-colleague-'||g,$1,'Generated','Colleague '||g,roles from
    (select roles from person where id=$2) teacher,generate_series(1,$3::int) g on conflict do nothing`,
    [school, DEMO.teacher, Math.ceil(pupils / 10)],
  );
  await sql.query(
    `insert into person (id,school_id,given_name,family_name,roles)
    select 'generated-student-'||g,$1,'Generated','Student '||g,roles from
    (select roles from person where id=$2) student,generate_series(1,$3::int) g on conflict do nothing`,
    [school, DEMO.student612, pupils],
  );
  const at = "2026-11-15T10:00:00.000Z";
  // One in five topics predates the normal school-year history window.
  const created =
    "case when g%10=4 then '2024-11-15T10:00:00.000Z' when g%10=9 then '2025-11-15T10:00:00.000Z' else $3 end";
  await sql.query(
    `insert into hub_topic(id,school_id,title,channel_id,created_by,created_at,last_at)
    select 'topic-'||g,$1,'Duty rotation '||g,'staff',$2,${created},${created}
    from generate_series($4::int,$5::int) g`,
    [school, colleague, at, previous / 400, total / 400 - 1],
  );
  async function batch(from: number): Promise<void> {
    if (from >= total) return;
    const end = Math.min(from + 100000, total);
    await sql.query(
      `insert into hub_message(id,client_id,topic_id,sender_id,author_id,body,sent_at,files)
      select 'entry-'||g,'replay-'||g,'topic-'||(g/400),$1,$1,
      case when g%100001=0 then 'Cafeteria umbrella handover' else 'Please check the rota before lunch '||g end,
      case when (g/400)%10=4 then '2024-11-15T10:00:00.000Z' when (g/400)%10=9 then '2025-11-15T10:00:00.000Z' else $2 end,
      case when g%250=0 then jsonb_build_array(jsonb_build_object(
        'name','rotas-'||g||'.pdf','type','application/pdf','caption','Canteen shift '||g,'key','sample-'||g||'.pdf'
      )) else '[]'::jsonb end
      from generate_series($3::int,$4::int) g`,
      [colleague, at, from, end - 1],
    );
    await batch(end);
  }
  await batch(previous);
  await sql.query(`update hub_topic h set last_seq=m.seq,last_sender_id=m.sender_id from
    (select distinct on (topic_id) topic_id,seq,sender_id from hub_message
      where topic_id like 'topic-%' order by topic_id,seq desc) m
    where h.id=m.topic_id`);
  await sql.query("analyze hub_message; analyze hub_topic; analyze person");
}

async function exercise(school: string, pupils: number, previous: number, total: number) {
  print(`Generating ${pupils} students plus the demo school and ${total} messages`);
  await grow(school, pupils, previous, total);
  const staff = (await teacher.directory()).channels.find((ch) => ch.id === "staff");
  assert(staff);
  print(`Staff ${staff.members.length}`);
  const message = (body: string): HubSend => ({
    senderId: DEMO.teacher,
    clientId: crypto.randomUUID(),
    body,
    files: [],
    mentions: [],
    target: { kind: "channel", channelId: staff.id, audience: staff.audience, title: "" },
    quote: null,
    poll: null,
    everyone: false,
    silent: false,
    scheduledAt: null,
  });
  const sample = message("Staff replay check");
  const replies = await Promise.all(Array.from({ length: 8 }, () => teacher.send(sample)));
  assert.equal(new Set(replies.map((reply) => reply.messageId)).size, 1);
  const topicId = replies[0]?.topicId;
  assert(topicId);
  assert.equal((await teacher.history({ topicId })).messages.length, 1);
  assert.equal((await teacher.history({ anchor: "entry-100" })).focus !== null, true);
  await assert.rejects(teacher.history({ anchor: "entry-1700" }), { code: "NOT_FOUND" });
  const documents = () => teacher.activity({ file: "document" });
  const results = await documents();
  assert(results.items.length > 0);
  assert(results.items.every((r) => r.message.files.length && r.message.sentAt >= "2026"));
  const search = () => teacher.activity({ phrase: "umbrella handover" });
  assert((await search()).items.length > 0);
  const caption = await teacher.activity({ phrase: "Canteen shift 0" });
  assert(caption.items.some((entry) => entry.message.id === "entry-0"));
  assert.equal((await teacher.activity({ phrase: "sample-0.pdf" })).items.length, 0);
  const common = () => teacher.activity({ phrase: "check the rota" });
  const first = await common();
  const last = first.items.at(-1)?.message.seq;
  assert(first.more && last);
  const next = await teacher.activity({ phrase: "check the rota", before: last });
  assert(
    next.items.length &&
      next.items.every((r) => r.message.seq < last && r.message.sentAt >= "2026"),
  );
  await measure("directory", () => teacher.directory());
  await measure("inbox", () => teacher.inbox({ filter: "all" }));
  await measure("open first unread", () =>
    teacher.history({ topicId: "topic-1", firstUnread: true }),
  );
  await measure("old message", () => teacher.history({ anchor: "entry-100" }));
  await measure("search", search, 8);
  await measure("common phrase", common, 8);
  await measure("documents", documents, 8);
  // Every word appears in every message, never as this phrase: the prefilter must still narrow.
  const soup = () => teacher.activity({ phrase: "lunch check" });
  assert.equal((await soup()).items.length, 0);
  await measure("word-soup phrase", soup, 8);
  await measure("typing", () =>
    teacher.state({ topicId: "topic-1", action: { kind: "typing", active: true } }),
  );
  // A full reconnect page of quotations that are no longer available.
  const addresses = Array.from({ length: 250 }, (_, index) => ({
    kind: "topic" as const,
    topicId: "topic-" + (index % 4),
    source: { messageId: "withdrawn-" + index, sourceEditedAt: null },
    replyClientId: crypto.randomUUID(),
  }));
  const receipts = () => teacher.destinations({ addresses });
  const checked = await receipts();
  assert.equal(checked.length, addresses.length);
  assert(checked.every((item) => item.quoteChanged && !item.replySent));
  await measure("250 queued quotes", receipts, 8);
  await measure("badge", () => teacher.pulse({ wait: false, after: "" }), 8);
  const burst = staff.members.slice(0, 8).map((id) => as(id).staffHub);
  await measure(
    "simultaneous reconnect",
    () => Promise.all(burst.map((client) => client.pulse({ wait: false, after: "before outage" }))),
    4,
    1500,
  );
  await measure("send", () => teacher.send(message("Lunch handover")));
  const poll = message("Where should we meet?");
  poll.poll = {
    question: "Choose a place",
    options: ["Hall", "Yard"],
    eligible: [],
    mode: "one",
    anonymous: false,
    changes: true,
    suggestions: false,
    results: "immediate",
    closesAt: null,
  };
  const { messageId } = await teacher.send(poll);
  assert(messageId);
  await measure(
    "vote burst",
    () =>
      Promise.all(
        burst.map((client) =>
          client.act({
            messageId,
            action: { kind: "vote", choices: [0] },
          }),
        ),
      ),
    3,
    1500,
  );
  assert.equal(
    (await teacher.history({ anchor: messageId })).messages[0]?.poll?.tallies?.[0]?.total,
    8,
  );
}

try {
  const { school } = await seed({ databaseUrl: url });
  await sql.connect();
  if (process.argv.includes("--roster")) await exercise(school.id, 5000, 0, 10000);
  else {
    await exercise(school.id, 100, 0, 10000);
    if (!process.argv.includes("--small")) {
      await exercise(school.id, 1000, 10000, 200000);
      await exercise(school.id, 5000, 200000, 2000000);
    }
  }
  assert(peak < 2048 * 1048576, "exceeded school load memory budget");
} finally {
  await sql.end();
  await closeAll();
  await databases.drop();
}

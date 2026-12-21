// #689. Keep the answer key independent of retrieval. The agent gets only a question,
// a signed-in client and its toolbox. No model service or access to the scoring data.
import { appendFile, writeFile } from "node:fs/promises";
import { countTokens } from "gpt-tokenizer";
import { PersonId, type ApiClient, type SchoolHit } from "@school-os/contract";
import { DEMO, type Dataset } from "@school-os/fake-data";
import { beforeAll, afterAll, expect, it } from "vitest";
import { serverAs, suiteDatabases, FAKE_SCHOOL_NOW } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

type Reply = { href: string; value: string; receipt?: string; prior?: string };
type Question = { asker: PersonId; query: string; expected: Reply | null; forbidden?: string[] };
type Schedule = { room?: string | undefined; days: number[]; startsAt: number; endsAt: number };
const schedule = (m: Schedule) => [m.room, m.days.join(","), m.startsAt, m.endsAt].join(" ");
const fullName = (p: { givenName: string; familyName: string }) => p.givenName + " " + p.familyName;
const personLink = (id: string) => "/staff-hub?person=" + encodeURIComponent(id);
const groupLink = (id: string) => "/groups#group-" + encodeURIComponent(id);
const classLink = (id: string) => "/classes/" + encodeURIComponent(id) + "/people";
const topicLink = (id: string) => "/staff-hub?topic=" + encodeURIComponent(id);
const postLink = (id: string) => "/staff-hub?message=" + encodeURIComponent(id);

function readHit(hit: SchoolHit): Reply | null {
  const { answer, href } = hit;
  if (!answer) return { href, value: hit.title };
  if (answer.kind === "teachers") return { href, value: answer.names.join(", ") };
  if (answer.kind === "meeting") return { href, value: schedule(answer.meeting) };
  const [current, last] = answer.decisions;
  const source = current?.sources[0];
  if (!current || !source || !last?.reopenedAt || current.reopenedAt || !current.at) return null;
  return {
    href,
    value: current.summary + " (" + current.resolver + ")",
    receipt: source.href,
    prior: last.summary ?? "",
  };
}

async function runAgent(api: ApiClient, question: string, withMap: boolean) {
  const trace: string[] = [];
  const errors: string[] = [];
  async function call<T>(name: string, input: unknown, request: () => Promise<T>) {
    const at = trace.push(JSON.stringify({ name, input })) - 1;
    const output = await request();
    trace[at] += "\n" + JSON.stringify(output);
    return output;
  }
  const directory = () => call("staffHub.directory", {}, () => api.staffHub.directory());
  async function solve(): Promise<Reply | null> {
    const words = question.replace(/[?؟]$/u, "");
    const teaching = /^(?:Who teaches|Who is teaching|من يدرس) (.+)$/iu.exec(words)?.[1];
    const decision =
      /^(?:What did we decide about|What was decided on|ماذا قررنا بشأن) (.+)$/iu.exec(words)?.[1];
    const meeting =
      /^(?:Where does|When does|What time does|أين تجتمع|متى تجتمع) (?:the )?(.+?)(?: meet)?$/iu.exec(
        words,
      )?.[1];
    const target = words.replace(/^(?:Find|Open|ابحث عن) /iu, "");
    if (withMap) {
      const op = teaching || decision || meeting ? "answer" : "find";
      const input = { query: op === "find" ? target : question, includeMap: true };
      const found = await call("core." + op, input, () => api.core[op](input));
      return found.kind === "FOUND" && found.items[0] ? readHit(found.items[0]) : null;
    }
    // Without the map, resolve foreign keys using the public tools a staff member already has.
    if (teaching) {
      const courses = await call("core.sections", {}, () => api.core.sections({}));
      const name = teaching
        .replace(/^Grade (\d+) (.+)$/iu, "$2 $1")
        .replace(/maths/i, "Math")
        .replace(
          /العلوم الصف ([٠-٩])/u,
          (_match, digit: string) => "Science " + (digit.charCodeAt(0) - 1632),
        )
        .toLowerCase();
      const row = courses.find((s) => s.courseName.toLowerCase() === name);
      if (!row) return null;
      const staff = await directory();
      return {
        href: classLink(row.id),
        value: staff.people
          .filter((p) => row.teacherIds.includes(p.id))
          .map(fullName)
          .join(", "),
      };
    }
    if (meeting) {
      const { groups } = await call("groups.list", {}, () => api.groups.list());
      const row = groups.find((g) => g.name.toLowerCase() === meeting.toLowerCase());
      return row?.schedule ? { href: groupLink(row.id), value: schedule(row.schedule) } : null;
    }
    if (decision) {
      const filter = { phrase: decision };
      const activity = await call("staffHub.activity", filter, () => api.staffHub.activity(filter));
      const topicId = activity.items[0]?.message.topicId;
      if (!topicId) return null;
      const { topic, receipts } = await call("staffHub.history", { topicId }, () =>
        api.staffHub.history({ topicId }),
      );
      const { items } = await call("staffHub.resolutions", { topicId }, () =>
        api.staffHub.resolutions({ topicId }),
      );
      const resolver = (await directory()).people.find((p) => p.id === topic.resolvedBy);
      if (!resolver || !items[0]?.reopenedAt || !receipts[0] || !topic.resolvedAt) return null;
      return {
        href: topicLink(topicId),
        value: topic.summary + " (" + fullName(resolver) + ")",
        receipt: postLink(receipts[0].messageId),
        prior: items[0].summary ?? "",
      };
    }
    const person = (await directory()).people.find((p) =>
      [fullName(p), p.arabicName].includes(target),
    );
    return person ? { href: personLink(person.id), value: fullName(person) } : null;
  }
  const reply = await solve().catch((err: unknown) => {
    errors.push(err instanceof Error ? err.message : String(err));
    return null;
  });
  const transcript = [question, ...trace, JSON.stringify(reply)].join("\n");
  return {
    reply,
    errors,
    calls: trace.length,
    tokens: countTokens(transcript),
    trace: trace.join("\n"),
  };
}

// Dates, names and assignments come from the generated school, never from search results.
async function questions(data: Dataset, head: ApiClient): Promise<Question[]> {
  const { principal, teacher, homeroomTeacher, office, assistant } = DEMO;
  const course = (name: string) => data.sections.find((s) => s.courseName === name)!;
  const set: Question[] = [];
  await head.core.changeName({
    kind: "add",
    target: { kind: "section", id: course("Math 8").id },
    name: "Gr. 8 boys",
  });
  for (const [asker, query, name] of [
    [teacher, "Who teaches Grade 8 boys maths?", "Math 8"],
    [assistant, "Who teaches Math 7?", "Math 7"],
    [teacher, "Who is teaching Geometry?", "Geometry"],
    [principal, "من يدرس العلوم الصف ٧؟", "Science 7"],
    [principal, "Who teaches Algebra II?", "Algebra II"],
    [principal, "Who teaches Arabic 6?", "Arabic 6"],
    [principal, "Who is teaching Biology?", "Biology"],
    [principal, "من يدرس English 8؟", "English 8"],
    [principal, "Who teaches Social Studies 7?", "Social Studies 7"],
    [principal, "Who teaches Islamic Studies 2?", "Islamic Studies 2"],
  ] as const) {
    const row = course(name);
    const names = row.teacherIds.map((id) => fullName(data.people.find((p) => p.id === id)!));
    set.push({ query, asker, expected: { href: classLink(row.id), value: names.join(", ") } });
  }
  for (const [asker, id, alias, query] of [
    [principal, teacher, "Ms Sara", "Find Ms Sara"],
    [teacher, office, "أمينة المكتب", "ابحث عن أمينة المكتب"],
    [teacher, principal, "Dr K", "Open Dr K"],
    [principal, PersonId.parse("staff-science"), "Coach Imran", "Find Coach Imran"],
  ] as const) {
    await head.core.changeName({ kind: "add", target: { kind: "person", id }, name: alias });
    set.push({
      query,
      asker,
      expected: { value: fullName(data.people.find((p) => p.id === id)!), href: personLink(id) },
    });
  }
  const { groups } = await head.groups.list();
  const circle = groups.find((g) => g.id === "group-hifdh")!;
  await head.groups.save({
    ...circle,
    schedule: { days: [2], startsAt: 900, endsAt: 940, room: "Room 5" },
  });
  for (const name of ["Tuesday Hifdh circle", "حلقة الثلاثاء"]) {
    await head.core.changeName({
      kind: "add",
      target: { kind: "studentGroup", id: circle.id },
      name,
    });
  }
  for (const [asker, query, id, value] of [
    [teacher, "Where does the soccer team meet?", "group-soccer", "Field 1,3 930 1020"],
    [
      homeroomTeacher,
      "When does reading intervention meet?",
      "group-reading",
      "Library 2,4 540 580",
    ],
    [principal, "What time does the Tuesday Hifdh circle meet?", "group-hifdh", "Room 5 2 900 940"],
    [principal, "أين تجتمع حلقة الثلاثاء؟", "group-hifdh", "Room 5 2 900 940"],
  ] as const)
    set.push({ query, asker, expected: { href: groupLink(id), value } });

  // Real changes of plan. A correct answer needs the new decision, its author, a link
  // to the supporting revision and the superseded decision, all in the same audience.
  const hub = head.staffHub;
  const { id } = await hub.channel({
    kind: "create",
    name: "Planning team",
    mode: "managed",
    members: [teacher],
    settings: {
      purpose: "Term planning",
      history: "all",
      since: null,
      start: "members",
      reply: "members",
      archived: false,
      idleDays: 0,
    },
  });
  const channel = (await hub.directory()).channels.find((c) => c.id === id)!;
  const decisions = [
    [
      "What did we decide about library hours?",
      "library hours",
      "Close at four",
      "Stay open until five",
    ],
    ["What was decided on lunch duty?", "lunch duty", "East doors", "Cover the west doors"],
    ["ماذا قررنا بشأن موعد الحافلة؟", "موعد الحافلة", "الساعة الثالثة", "الساعة الرابعة"],
    [
      "What did we decide about the art fair?",
      "the art fair",
      "Use the gym",
      "Use the school hall",
    ],
    ["What was decided on sports day?", "sports day", "Hold on Tuesday", "Move to Thursday"],
    ["ماذا قررنا بشأن رحلة العلوم؟", "رحلة العلوم", "يوم الأحد", "يوم الإثنين"],
    ["What did we decide about parent night?", "parent night", "Start at six", "Start at seven"],
    ["What was decided on winter uniforms?", "winter uniforms", "Grey only", "Allow navy too"],
    [
      "What did we decide about school photos?",
      "school photos",
      "Book next week",
      "Book after break",
    ],
  ] as const;
  for (const [query, title, prior, summary] of decisions) {
    const post = await hub.send({
      senderId: principal,
      clientId: crypto.randomUUID(),
      body: title + " — " + summary,
      target: { kind: "channel", channelId: id, title, audience: channel.audience },
      files: [],
      poll: null,
      quote: null,
      mentions: [],
      everyone: false,
      silent: false,
      scheduledAt: null,
    });
    const topicId = post.topicId!,
      messageId = post.messageId!;
    await hub.organise({ topicId, action: { kind: "resolve", summary: prior } });
    await hub.organise({ topicId, action: { kind: "reopen" } });
    await hub.organise({
      topicId,
      action: { kind: "resolve", summary, receipts: [{ messageId, editedAt: null }] },
    });
    set.push({
      query,
      asker: teacher,
      expected: {
        href: topicLink(topicId),
        value: summary + " (Khadija Abdullah-Rahman)",
        prior,
        receipt: postLink(messageId),
      },
    });
    if (title === "library hours")
      set.push({
        asker: homeroomTeacher,
        query: "What was decided on library hours?",
        expected: null,
        forbidden: [topicId, messageId, prior, summary],
      });
  }
  set.push({
    asker: teacher,
    query: "Where does reading intervention meet?",
    expected: null,
    forbidden: ["group-reading"],
  });
  set.push({
    asker: assistant,
    query: "Who teaches Chemistry?",
    expected: null,
    forbidden: [course("Chemistry").id],
  });
  return set;
}

describePostgres("School map evaluation", () => {
  const dbs = suiteDatabases("mapquestions");
  let db: typeof import("./db/index.ts");
  let app: typeof import("./app.ts").app;
  let data: Dataset;
  const as = serverAs(() => app);
  beforeAll(async () => {
    process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    db = await import("./db/index.ts");
    app = (await import("./app.ts")).app;
    const { seed } = await import("./db/seed.ts");
    data = await seed({ hostname: "localhost", databaseUrl: dbs.url("school") });
  }, 120_000);
  afterAll(async () => {
    await db.closeAll();
    await dbs.drop();
  }, 60_000);
  it("answers at least 90% with sources, at most half the calls and no disclosure", async () => {
    const cases = await questions(data, as(DEMO.principal));
    expect(new Set(cases.map((c) => c.query)).size).toBe(30);
    // A genuine competing result for each phrase. Neither participant asks any
    // of the questions. Look for their private text and IDs in *every* tool reply.
    const recipient = PersonId.parse("staff-science");
    const office = as(DEMO.office).staffHub;
    expect(cases.every((q) => q.asker !== recipient && q.asker !== DEMO.office)).toBe(true);
    const marker = "Private timetable draft";
    const post = await office.send({
      senderId: DEMO.office,
      clientId: crypto.randomUUID(),
      target: { kind: "direct", recipients: [recipient] },
      body: [marker, ...cases.map((q) => q.query)].join("\n"),
      files: [],
      poll: null,
      quote: null,
      mentions: [],
      everyone: false,
      silent: false,
      scheduledAt: null,
    });
    const privateTopic = post.topicId!;
    const privateMessage = post.messageId!;
    expect((await office.history({ topicId: privateTopic })).messages.map((m) => m.id)).toContain(
      privateMessage,
    );
    const positive = await as(recipient).core.find({ query: "type:message " + marker });
    expect(positive.items.map((hit) => hit.id)).toContain(privateMessage);
    const denied = [privateTopic, privateMessage, marker];
    const score = () => ({ correct: 0, calls: 0, tokens: 0, errors: 0, leaks: 0 });
    const existing = score(),
      map = score();
    const rows = [
      "## School map evaluation",
      "",
      "The offline agent receives each question without retaining earlier answers. Cells give result, calls, o200k tokens and tool errors. Times are school minutes after midnight. A refusal must reveal no restricted data.",
      "",
      "| Asker | Question | Expected answer and source | Existing tools | With map |",
      "|---|---|---|---|---|",
    ];
    for (const { asker, query, expected, forbidden = [] } of cases) {
      const run = async (withMap: boolean) => {
        const result = await runAgent(as(asker), query, withMap);
        const { reply, errors, calls, tokens, trace } = result;
        const leak =
          (!expected && reply !== null) ||
          [...denied, ...forbidden].some((secret) => trace.includes(secret));
        const correct =
          !leak &&
          !errors.length &&
          (expected === null
            ? !reply
            : reply?.value === expected.value &&
              reply.href === expected.href &&
              reply.receipt === expected.receipt &&
              reply.prior === expected.prior);
        const totals = withMap ? map : existing;
        totals.correct += Number(correct);
        totals.calls += calls;
        totals.tokens += tokens;
        totals.errors += errors.length;
        totals.leaks += Number(leak);
        if (errors.length || leak || (withMap && !correct))
          console.log("Question missed", { query, withMap, reply, errors, leak, expected });
        return [leak ? "leak" : correct ? "pass" : "miss", calls, tokens, errors.length].join(
          " / ",
        );
      };
      const key = expected
        ? [expected.value, expected.href, expected.prior, expected.receipt]
            .filter(Boolean)
            .join(" · ")
        : "Refuse";
      rows.push("| " + [asker, query, key, await run(false), await run(true)].join(" | ") + " |");
    }
    const metrics = JSON.stringify({ questions: cases.length, existing, map });
    console.log("School map", metrics);
    const report = [...rows, "", "Totals for 30 questions", "", "```json", metrics, "```", ""].join(
      "\n",
    );
    const summary = process.env["GITHUB_STEP_SUMMARY"];
    if (summary) await appendFile(summary, report);
    const file = process.env["SEARCH_EVAL_REPORT"];
    if (file) await writeFile(file, report);
    expect(existing.errors + map.errors).toBe(0);
    expect(existing.leaks + map.leaks).toBe(0);
    expect(map.correct / cases.length).toBeGreaterThanOrEqual(0.9);
    expect(2 * map.calls).toBeLessThanOrEqual(existing.calls);
  }, 120_000);
});

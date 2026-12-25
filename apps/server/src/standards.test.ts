// Curriculum standards (issue 606): reading files and links runs anywhere; saving needs PostgreSQL. Links go
// only to a server on this machine, never to CPALMS.
import { ORPCError } from "@orpc/client";
import type { StandardsPreview, StandardsSource } from "@school-os/contract";
import { isPrivateEndpoint, MAX_IMPORT_BYTES, MAX_STANDARDS_BYTES } from "@school-os/contract";
import { DEMO } from "@school-os/fake-data";
import { and, eq, inArray } from "drizzle-orm";
import { createServer, type Server } from "node:http";
import { lookup } from "node:dns";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LinkGuard } from "./standards-link.ts";
import { FAKE_SCHOOL_NOW, serverAs, suiteDatabases } from "./test-databases.ts";
import { describePostgres } from "./testing.ts";

// Chosen before any server module loads: the settings are read once, on import (test-databases.test.ts).
const dbs = suiteDatabases("standards");
process.env["CONTROL_DATABASE_URL"] = dbs.url("control");
const { readCase, readStandardsCsv } = await import("./standards-import.ts");

let stub: Server;
let base = "";
const answers = new Map<
  string,
  { status?: number; location?: string; body?: string | Uint8Array }
>();
let hits: string[] = [];
/** The real checks, with this file's own stub let through. */
const guard = (over: Partial<LinkGuard> = {}): LinkGuard => ({
  isPrivate: (url) => !url.startsWith(`${base}/`) && isPrivateEndpoint(url),
  lookup: (hostname, options, callback) => lookup(hostname, options, callback),
  timeoutMs: 2_000,
  ...over,
});
// The procedures reach the stub too; everything else about the link stays the real code.
vi.mock("./standards-link.ts", async (load) => {
  const real = await load<typeof import("./standards-link.ts")>();
  return { ...real, readLink: (url: string) => real.readLink(url, guard()) };
});
const { readLink } =
  await vi.importActual<typeof import("./standards-link.ts")>("./standards-link.ts");

beforeAll(async () => {
  stub = createServer((req, res) => {
    const path = req.url ?? "";
    hits.push(path);
    const answer = answers.get(path);
    if (!answer) return; // Never answers.
    res.writeHead(answer.status ?? 200, answer.location ? { location: answer.location } : {});
    res.end(answer.body ?? "");
  });
  await new Promise<void>((resolve) => stub.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${Reflect.get(stub.address() ?? {}, "port")}`;
});
beforeEach(() => {
  answers.clear();
  hits = [];
});
afterAll(async () => {
  stub.closeAllConnections();
  await new Promise<void>((resolve) => stub.close(() => resolve()));
});

type Item = { id: string; code?: string; text: string; grades?: string[]; parent?: string };
/** A CASE package as CPALMS writes one, with every item a child of the document unless it names a parent. */
function casePackage(items: Item[], doc = "doc-1", title = "Mathematics (B.E.S.T.)") {
  return {
    CFDocument: {
      identifier: doc,
      title,
      subject: ["Mathematics"],
      licenseURI: { identifier: "licence-1", title: "CPALMS License", uri: "https://example.org" },
    },
    CFItems: items.map((i) => ({
      identifier: i.id,
      humanCodingScheme: i.code,
      fullStatement: i.text,
      educationLevel: i.grades ?? ["K", "5"],
      CFItemTypeURI: { title: "Standard" },
    })),
    CFAssociations: items.map((i, n) => ({
      associationType: "isChildOf",
      originNodeURI: { identifier: i.id },
      destinationNodeURI: { identifier: i.parent ?? doc },
      sequenceNumber: n + 1,
    })),
    CFDefinitions: { CFLicenses: [{ identifier: "licence-1", licenseText: "May be duplicated." }] },
  };
}
const strand = { id: "g-strand", code: "MA.5.NSO", text: "Number Sense" };
const place = {
  id: "g-1",
  code: "MA.5.NSO.1",
  text: "Understand place value.",
  parent: "g-strand",
};
const round = { id: "g-2", code: "MA.5.NSO.2", text: "Round decimals.", parent: "g-strand" };

const problemOf = (read: ReturnType<typeof readCase>) => (read.ok ? undefined : read.problem);
const caseProblem = (value: unknown) => problemOf(readCase(JSON.stringify(value)));
const HEAD = "id,code,text,subject,grade,parent_code";
const csvProblem = (...rows: string[]) =>
  problemOf(readStandardsCsv([HEAD, ...rows].join("\n"), { title: "Ours" }));

describe("reading a CASE package", () => {
  it("builds the tree, parents first, in the publisher's order, with grades and licence", () => {
    // Listed child first, and the sequence numbers reversed.
    const pack = casePackage([round, place, strand]);
    pack.CFAssociations.forEach((a, i) => (a.sequenceNumber = 3 - i));
    const read = readCase(JSON.stringify(pack));
    if (!read.ok) throw new Error(read.problem.code);
    expect(read.value).toMatchObject({
      sourceId: "doc-1",
      title: "Mathematics (B.E.S.T.)",
      notice: "May be duplicated.",
    });
    expect(read.value.standards.map((s) => [s.code, s.parent, s.grades])).toEqual([
      ["MA.5.NSO", null, [0, 5]],
      ["MA.5.NSO.1", 0, [0, 5]],
      ["MA.5.NSO.2", 0, [0, 5]],
    ]);
  });

  it("names the item or the place that is wrong", () => {
    expect(problemOf(readCase("<html>"))).toEqual({ code: "notJson" });
    expect(caseProblem({ CFDocuments: [] })).toEqual({ code: "notPackage" });
    expect(caseProblem(casePackage([]))).toEqual({ code: "empty" });
    expect(caseProblem(casePackage([strand, { id: "g-9", code: "MA.9", text: " " }]))).toEqual({
      code: "badItem",
      item: "MA.9",
      detail: "fullStatement",
    });
    expect(caseProblem(casePackage([strand, { id: "g-9", text: "bad\0byte" }]))).toMatchObject({
      code: "badItem",
      item: "g-9",
    });
    expect(caseProblem({ ...casePackage([strand]), CFItems: [7] })).toMatchObject({
      code: "badItem",
      item: "#1",
    });
    expect(caseProblem(casePackage([strand, { ...place, id: "g-strand" }]))).toEqual({
      code: "duplicateId",
      item: "MA.5.NSO.1",
      detail: "g-strand",
    });
    expect(caseProblem(casePackage([place]))).toEqual({
      code: "missingParent",
      item: "MA.5.NSO.1",
      detail: "g-strand",
    });
    const cut = casePackage([strand, place]);
    cut.CFItems.pop();
    expect(caseProblem(cut)).toEqual({ code: "missingItem", detail: "g-1" });
  });

  it("refuses a loop and a second parent, and names one that is in the loop", () => {
    const a = { id: "a", code: "A", text: "a", parent: "b" };
    const b = { id: "b", code: "B", text: "b", parent: "a" };
    // "Under" hangs below the loop without being part of it.
    const under = { id: "u", code: "Under", text: "u", parent: "a" };
    const loop = caseProblem(casePackage([under, strand, a, b]));
    expect(loop?.code).toBe("cycle");
    expect(["A", "B"]).toContain(loop?.item);
    expect(caseProblem(casePackage([{ ...strand, parent: "g-strand" }]))).toMatchObject({
      code: "cycle",
      item: "MA.5.NSO",
    });
    const two = casePackage([strand, place]);
    two.CFAssociations.push({
      associationType: "isChildOf",
      originNodeURI: { identifier: "g-1" },
      destinationNodeURI: { identifier: "doc-1" },
      sequenceNumber: 9,
    });
    expect(caseProblem(two)).toEqual({ code: "twoParents", item: "MA.5.NSO.1" });
  });

  it("allows a code used twice, and says so", () => {
    const read = readCase(JSON.stringify(casePackage([strand, { ...place, code: "MA.5.NSO" }])));
    expect(read.ok && read.value.repeatedCodes).toEqual(["MA.5.NSO"]);
  });
});

describe("reading a spreadsheet", () => {
  it("reads grades, ranges, blank rows and parents listed after their children", () => {
    const read = readStandardsCsv(
      [
        "ID,Code,Text,Subject,Grade,Parent code",
        "x1,Q.1,Recite,Quran,K-2,Q",
        ",,,,,",
        ',Q,"Reading, aloud",Quran,"3; 5",',
        ",Q.2,'-ing words,Quran,,Q",
      ].join("\n"),
      { title: "Quran" },
    );
    if (!read.ok) throw new Error(read.problem.code);
    expect(read.value.standards).toMatchObject([
      { sourceId: null, code: "Q", text: "Reading, aloud", grades: [3, 5], parent: null, row: 4 },
      { sourceId: "x1", code: "Q.1", grades: [0, 1, 2], parent: 0, row: 2 },
      { sourceId: null, code: "Q.2", text: "-ing words", grades: [], parent: 0, row: 5 },
    ]);
  });

  it("names the row that is wrong, counted as the spreadsheet counts it", () => {
    expect(problemOf(readStandardsCsv("code,text\nA,b", { title: "x" }))).toEqual({
      code: "missingColumns",
      detail: "subject, grade, parent_code",
    });
    expect(csvProblem()).toEqual({ code: "empty" });
    expect(csvProblem(",,,,,", ",,No code,,,")).toEqual({
      code: "missingValue",
      row: 3,
      detail: "code",
    });
    expect(csvProblem(",A,a,,12-Sep,")).toEqual({ code: "badGrade", row: 2, detail: "12-Sep" });
    expect(csvProblem(",A,a,,5-3,")).toMatchObject({ code: "badGrade" });
    expect(csvProblem(",A,a,,13,")).toMatchObject({ code: "badGrade" });
    expect(csvProblem(",A,a,,,", ",A,b,,,")).toEqual({
      code: "duplicateCode",
      row: 3,
      detail: "A",
    });
    expect(csvProblem("1,A,a,,,", "1,B,b,,,")).toEqual({
      code: "duplicateId",
      row: 3,
      detail: "1",
    });
    expect(csvProblem(",A,a,,,Z")).toEqual({ code: "missingParent", row: 2, detail: "Z" });
    expect(csvProblem(",A,a,,,B", ",B,b,,,A")).toMatchObject({ code: "cycle", row: 2 });
    expect(csvProblem(`,A,${"x".repeat(20_001)},,,`)).toMatchObject({ code: "badValue", row: 2 });
  });
});

describe("a damaged spreadsheet", () => {
  it("is refused at the row whose quote never closes or doesn't wrap its cell", () => {
    // Read leniently, row 3 vanishes into row 2, and a re-import would retire it.
    expect(csvProblem('1,A,"Read,Quran,5,', "2,B,Write,Quran,5,")).toEqual({
      code: "badQuotes",
      row: 2,
    });
    expect(csvProblem(",Z,z,,,", '1,A,"Read,Quran,5,', '2,B,"Write",Quran,5,')).toEqual({
      code: "badQuotes",
      row: 3,
    });
    expect(csvProblem('1,A,a 5" line,Quran,5,', '2,B,a 6" line,Quran,5,')).toEqual({
      code: "badQuotes",
      row: 2,
    });
  });

  it("is refused at the row with more cells than columns", () => {
    expect(csvProblem(",A,a,,,", ",B,Read, aloud,Quran,5,A")).toEqual({
      code: "extraCells",
      row: 3,
    });
  });

  it("is refused when only an empty cell sticks out, unless the whole sheet has it", () => {
    const heading = "1,2,Reading,ELA,1,";
    const shifted = "2,5,Blend sounds,ELA,1,2,";
    expect(csvProblem(heading, shifted)).toEqual({ code: "extraCells", row: 3 });
    const wide = (...rows: string[]) =>
      problemOf(readStandardsCsv([HEAD, ...rows].map((r) => `${r},,`).join("\n"), { title: "x" }));
    expect(wide(heading, "2,5,Blend sounds,ELA,1,2")).toBeUndefined();
    expect(wide(heading, shifted)).toEqual({ code: "extraCells", row: 3 });
    const uneven = [`${HEAD},,`, `${heading},,`, shifted].join("\n");
    expect(problemOf(readStandardsCsv(uneven, { title: "x" }))).toEqual({
      code: "extraCells",
      row: 3,
    });
  });

  it("says to use commas when the columns are separated by semicolons or tabs", () => {
    for (const [mark, name] of [
      [";", "a, b"],
      ["\t", 'say "hi"'],
    ] as const) {
      const file = [HEAD, `,A,${name},Quran,5,`].map((r) => r.split(",").join(mark)).join("\r\n");
      expect(problemOf(readStandardsCsv(`\uFEFF${file}`, { title: "x" }))).toEqual({
        code: "notCommas",
      });
      const quoted = HEAD.split(",").map((h) => `"${h}"`);
      expect(problemOf(readStandardsCsv(quoted.join(mark), { title: "x" }))).toEqual({
        code: "notCommas",
      });
    }
    expect(csvProblem(",A,one; two; three,Quran,K; 1; 2,")).toBeUndefined();
  });

  it("isn't what Excel, Google Sheets or LibreOffice save", () => {
    const read = (...rows: string[]) =>
      readStandardsCsv(`\uFEFF${rows.join("\r\n")}\r\n`, { title: "Ours" });
    // Quotes doubled and line breaks inside a cell; empty columns after the last; and Excel's rows
    // without their last commas, where 16 in a row have nothing there (Microsoft KB 77295).
    const saved = read(
      `${HEAD},,`,
      ',Q,"Say ""hi"", then\nread",Quran,5,,,',
      ",Q.1,Recite,Quran,5,Q,,",
      ",Q.2,Memorise,Quran",
      ",Q.3,Review",
    );
    if (!saved.ok) throw new Error(saved.problem.code);
    expect(saved.value.standards.map((s) => [s.code, s.text, s.grades.length])).toEqual([
      ["Q", 'Say "hi", then\nread', 1],
      ["Q.1", "Recite", 1],
      ["Q.2", "Memorise", 0],
      ["Q.3", "Review", 0],
    ]);
  });
});

describe("reading a link", () => {
  const read = (path: string, over?: Partial<LinkGuard>) => readLink(`${base}${path}`, guard(over));
  const problem = (code: string, detail?: string) => ({
    problem: { code, ...(detail ? { detail } : {}) },
  });

  it("refuses the school's own network, cloud metadata and other protocols", async () => {
    const inside = [
      `${base}/ok`,
      "http://localhost/x",
      "http://10.0.0.1/x",
      "http://169.254.169.254/latest/meta-data/",
      "http://2852039166/",
      "http://[::1]/x",
      "http://[::ffff:169.254.169.254]/",
    ];
    for (const url of inside)
      expect({ url, ...(await readLink(url)) }).toEqual({ url, ...problem("linkPrivate") });
    expect(await readLink("file:///etc/passwd")).toEqual(problem("linkFailed"));
    expect(hits).toEqual([]);
  });

  it("refuses a public name that DNS points at the school's own network", async () => {
    // The name passes; the address, checked when connecting, doesn't.
    const { publicOnly } = await import("./webhooks.ts");
    const url = `${base.replace("127.0.0.1", "localhost")}/ok`;
    expect(await readLink(url, guard({ isPrivate: () => false, lookup: publicOnly }))).toEqual(
      problem("linkPrivate"),
    );
    expect(hits).toEqual([]);
  });

  it("follows a redirect, but not to a private address, another protocol or round in circles", async () => {
    answers.set("/moved", { status: 302, location: "/ok" });
    answers.set("/ok", { body: "{}" });
    answers.set("/inside", { status: 302, location: "http://169.254.169.254/latest/meta-data/" });
    answers.set("/file", { status: 302, location: "file:///etc/passwd" });
    answers.set("/round", { status: 302, location: "/round" });
    expect(await read("/moved")).toEqual({ text: "{}" });
    expect(await read("/inside")).toEqual(problem("linkPrivate"));
    expect(await read("/file")).toEqual(problem("linkFailed"));
    hits = [];
    expect(await read("/round")).toEqual(problem("linkFailed"));
    expect(hits).toHaveLength(4);
  });

  it("refuses a link with a user name or password, which would be stored", async () => {
    answers.set("/ok", { body: "{}" });
    for (const login of ["me:secret@", "me@"])
      expect(
        await readLink(`${base.replace("//", `//${login}`)}/ok`, guard({ isPrivate: () => false })),
      ).toEqual(problem("linkLogin"));
    expect(hits).toEqual([]);
  });

  it("refuses text that isn't UTF-8 instead of saving it with letters lost", async () => {
    answers.set("/latin1", { body: Buffer.from('{"title":"Espa\u00f1ol"}', "latin1") });
    expect(await read("/latin1")).toEqual(problem("linkNotUtf8"));
  });

  it("stops at the size and time limits, and gives an error's status but not its text", async () => {
    answers.set("/full", { body: "x".repeat(MAX_STANDARDS_BYTES) });
    answers.set("/big", { body: "x".repeat(MAX_STANDARDS_BYTES + 1) });
    answers.set("/down", { status: 500, body: "secret detail" });
    expect(await read("/full", { timeoutMs: 20_000 })).toHaveProperty("text");
    expect(await read("/big", { timeoutMs: 20_000 })).toEqual(problem("linkTooBig"));
    expect(await read("/down")).toEqual(problem("linkStatus", "500"));
    expect(await read("/silent", { timeoutMs: 100 })).toEqual(problem("linkFailed"));
  });
});

describePostgres("standard sets on PostgreSQL", () => {
  let index: typeof import("./db/index.ts");
  let app: typeof import("./app.ts").app;
  beforeAll(async () => {
    (await import("./clock.ts")).setNow(FAKE_SCHOOL_NOW);
    index = await import("./db/index.ts");
    ({ app } = await import("./app.ts"));
    const { seed } = await import("./db/seed.ts");
    await seed({ hostname: "localhost", databaseUrl: dbs.url("school") });
  }, 120_000);
  afterAll(async () => {
    await index.closeAll();
    await dbs.drop();
  }, 60_000);

  const as = serverAs(() => app);
  const principal = as(DEMO.principal);
  const code = (p: Promise<unknown>) =>
    p.then(
      () => "ok",
      (e: unknown) => (e instanceof ORPCError ? e.code : String(e)),
    );
  const db = () => index.schoolDb(dbs.url("school"));
  /** Every row of a set, retired ones too, by code. */
  const rowsOf = async (setId: string) => {
    const { standard } = index.schoolSchema;
    const rows = await db().select().from(standard).where(eq(standard.setId, setId));
    return new Map(rows.map((r) => [r.code, r]));
  };
  async function ready(source: StandardsSource, setId?: string): Promise<StandardsPreview> {
    const preview = await principal.standards.preview({ source, ...(setId ? { setId } : {}) });
    if (preview.kind === "problem") throw new Error(JSON.stringify(preview.problem));
    return preview;
  }
  async function save(source: StandardsSource, setId?: string) {
    const preview = await ready(source, setId);
    const saved = await principal.standards.import({
      source,
      fingerprint: preview.fingerprint,
      ...(setId ? { setId } : {}),
    });
    if (saved.kind !== "saved") throw new Error(JSON.stringify(saved));
    return { preview, set: saved.set };
  }
  const counts = (p: StandardsPreview) => [
    p.added.count,
    p.changed.count,
    p.returned.count,
    p.retired.count,
    p.unchanged,
  ];
  const caseFile = (items: Item[], doc: string, title?: string): StandardsSource => ({
    kind: "case",
    file: JSON.stringify(casePackage(items, doc, title)),
  });

  it("imports a CASE link, and a re-import rewords, adds, retires and brings back by permanent ID", async () => {
    const source: StandardsSource = { kind: "link", url: `${base}/math.json` };
    const serve = (items: Item[]) =>
      answers.set("/math.json", { body: JSON.stringify(casePackage(items, "doc-link")) });
    serve([strand, place, round]);
    const first = await save(source);
    expect(counts(first.preview)).toEqual([3, 0, 0, 0, 0]);
    expect(first.preview).toMatchObject({ updates: null, upToDate: false });
    expect(first.set).toMatchObject({
      title: "Mathematics (B.E.S.T.)",
      source: "case",
      url: source.url,
      notice: "May be duplicated.",
      active: true,
      current: 3,
      retired: 0,
    });
    const setId = first.set.id;
    const before = await rowsOf(setId);
    expect(before.get("MA.5.NSO.1")).toMatchObject({
      sourceId: "g-1",
      parentId: before.get("MA.5.NSO")?.id,
      grades: [0, 5],
      type: "Standard",
      subject: "Mathematics",
    });
    expect(await ready(source, setId)).toMatchObject({ upToDate: true, unchanged: 3 });

    // Reworded under the same ID, one gone, one new.
    const added = { id: "g-3", code: "MA.5.NSO.3", text: "Add decimals.", parent: "g-strand" };
    serve([strand, { ...place, text: "Know place value." }, added]);
    const second = await save(source, setId);
    expect(counts(second.preview)).toEqual([1, 1, 0, 1, 1]);
    expect(second.preview.changed.first).toEqual([
      {
        code: "MA.5.NSO.1",
        text: "Know place value.",
        subject: "Mathematics",
        grades: [0, 5],
        type: "Standard",
        parent: "MA.5.NSO",
        before: { text: "Understand place value." },
      },
    ]);
    expect(second.set).toMatchObject({ id: setId, current: 3, retired: 1 });
    const after = await rowsOf(setId);
    expect(after.get("MA.5.NSO.1")).toMatchObject({
      id: before.get("MA.5.NSO.1")?.id,
      text: "Know place value.",
    });
    expect(after.get("MA.5.NSO.2")).toMatchObject({
      id: before.get("MA.5.NSO.2")?.id,
      retired: true,
    });
    expect((await principal.standards.list({ setId })).map((s) => s.code)).toEqual([
      "MA.5.NSO",
      "MA.5.NSO.1",
      "MA.5.NSO.3",
    ]);

    // The retired one returns as itself.
    serve([strand, place, round, added]);
    const third = await save(source);
    expect(counts(third.preview)).toEqual([0, 1, 1, 0, 2]);
    expect((await rowsOf(setId)).get("MA.5.NSO.2")).toMatchObject({
      id: before.get("MA.5.NSO.2")?.id,
      retired: false,
    });

    const { auditEntry } = index.schoolSchema;
    const logged = await db()
      .select()
      .from(auditEntry)
      .where(and(eq(auditEntry.action, "standards.imported"), eq(auditEntry.subjectId, setId)))
      .orderBy(auditEntry.at);
    expect(logged.map((e) => e.details)).toMatchObject([
      { added: 3, source: "link" },
      { added: 1, changed: 1, retired: 1, returned: 0 },
      { changed: 1, returned: 1 },
    ]);
  });

  it("saves nothing when the link's file or the set changed since the preview", async () => {
    const source: StandardsSource = { kind: "link", url: `${base}/stale.json` };
    const serve = (items: Item[]) =>
      answers.set("/stale.json", { body: JSON.stringify(casePackage(items, "doc-stale")) });
    serve([strand]);
    const { fingerprint } = await ready(source);
    serve([strand, place]);
    expect(await principal.standards.import({ source, fingerprint })).toEqual({ kind: "stale" });
    expect((await principal.standards.sets()).some((s) => s.url === source.url)).toBe(false);

    // Two people save from the same preview: the second is told, and one set is made.
    const same = await ready(source);
    const both = await Promise.all(
      [1, 2].map(() => principal.standards.import({ source, fingerprint: same.fingerprint })),
    );
    expect(both.map((r) => r.kind).toSorted()).toEqual(["saved", "stale"]);
    expect((await principal.standards.sets()).filter((s) => s.url === source.url)).toHaveLength(1);
  });

  it("imports a spreadsheet, gives rows permanent IDs, and matches on them afterwards", async () => {
    const csv = (...rows: string[]): StandardsSource => ({
      kind: "csv",
      title: "Quran",
      file: [HEAD, ...rows].join("\n"),
    });
    const { set } = await save(csv(",Q,Reading,Quran,5,", ",Q.1,Recite,Quran,5,Q"));
    expect(set).toMatchObject({ source: "csv", current: 2, url: null });
    const [q, q1] = await principal.standards.list({ setId: set.id });
    if (!q || !q1) throw new Error("two standards");
    expect(q1).toMatchObject({ parentId: q.id, code: "Q.1" });

    // The same file without the IDs would retire both and add two strangers: ask for the ID instead.
    const blind = csv(",Q,Reading,Quran,5,", ",Q.1,Recite,Quran,5,Q");
    expect(await principal.standards.preview({ source: blind, setId: set.id })).toEqual({
      kind: "problem",
      problem: { code: "codeNeedsId", row: 2, detail: "Q" },
    });
    // With them, even a new code keeps the standard, and its old code is free for another.
    const filled = csv(
      `${q.sourceId},Q,Reading,Quran,5,`,
      `${q1.sourceId},Q.9,Recite well,Quran,5,Q`,
      ",Q.1,Memorise,Quran,5,Q",
    );
    // Without the set it updates, that file would copy it.
    expect(await principal.standards.preview({ source: filled })).toEqual({
      kind: "problem",
      problem: { code: "idInOtherSet", row: 2, detail: "Quran" },
    });
    const next = await save(filled, set.id);
    expect(counts(next.preview)).toEqual([1, 1, 0, 0, 1]);
    const rows = await rowsOf(set.id);
    expect(rows.get("Q.9")?.id).toBe(q1.id);
    expect(rows.get("Q.1")?.id).not.toBe(q1.id);
  });

  it("still updates a spreadsheet's set after a CASE package brings one of its IDs", async () => {
    const [a, b] = ["5b0f8a52-1d9e-4c55-9b1e-2f6f5a1c0001", "5b0f8a52-1d9e-4c55-9b1e-2f6f5a1c0002"];
    const sheet = (...rows: string[]): StandardsSource => ({
      kind: "csv",
      title: "Shared IDs",
      file: [HEAD, ...rows].join("\n"),
    });
    const { set } = await save(sheet(`${a},S.1,One,,,`));
    const items = [a, b].map((id, i) => ({ id, code: `C.${i}`, text: "Theirs" }));
    await save(caseFile(items, "doc-shared", "Shared by CASE"));
    const next = await save(sheet(`${a},S.1,One again,,,`), set.id);
    expect(counts(next.preview)).toEqual([0, 1, 0, 0, 0]);
    // An ID this set doesn't have is still another set's.
    expect(
      await principal.standards.preview({
        source: sheet(`${a},S.1,One again,,,`, `${b},S.2,Two,,,`),
        setId: set.id,
      }),
    ).toEqual({
      kind: "problem",
      problem: { code: "idInOtherSet", row: 3, detail: "Shared by CASE" },
    });
  });

  it("shows the old and new value of everything that changes, and where a new standard goes", async () => {
    const sheet = (...rows: string[]): StandardsSource => ({
      kind: "csv",
      title: "Phonics",
      file: [HEAD, ...rows].join("\n"),
    });
    const heads = ["h1,1,Letters,ELA,,", "h2,2,Sounds,ELA,,"];
    const { preview, set } = await save(sheet(...heads, "x,5,Blend sounds,ELA,1,2"));
    expect(preview.added.first.at(-1)).toEqual({
      code: "5",
      text: "Blend sounds",
      subject: "ELA",
      grades: [1],
      type: null,
      parent: "2",
    });
    const next = await ready(sheet(...heads, "x,6,Blend sounds,Phonics,K-1,1"), set.id);
    expect(next.changed.first).toEqual([
      {
        code: "6",
        text: "Blend sounds",
        subject: "Phonics",
        grades: [0, 1],
        type: null,
        parent: "1",
        before: { code: "5", subject: "ELA", grades: [1], parent: "2" },
      },
    ]);
    // Brought back with another parent.
    await save(sheet(...heads), set.id);
    const back = await ready(sheet(...heads, "x,5,Blend sounds,ELA,1,"), set.id);
    expect(back.returned.first).toMatchObject([{ parent: null, before: { parent: "2" } }]);
    // A CASE parent with no code goes by its text; a type can change too.
    const top = { id: "p", text: "Number sense" };
    const child = { id: "c", code: "C", text: "Count", parent: "p" };
    const pack = await ready(caseFile([top, child], "doc-named", "Named"));
    expect(pack.added.first[1]).toMatchObject({ parent: "Number sense", type: "Standard" });
  });

  it("shows a new title, notice, link and order before it saves them", async () => {
    const pack = casePackage([strand, place, round], "doc-renamed", "Old name");
    const first = await save({ kind: "case", file: JSON.stringify(pack) });
    expect(first.preview).toMatchObject({ before: {}, moved: false });
    const renamed = casePackage([strand, round, place], "doc-renamed", "New name");
    renamed.CFDefinitions.CFLicenses = [];
    renamed.CFDocument.licenseURI.title = "";
    answers.set("/renamed.json", { body: JSON.stringify(renamed) });
    const url = `${base}/renamed.json`;
    const { preview, set } = await save({ kind: "link", url });
    expect(counts(preview)).toEqual([0, 0, 0, 0, 3]);
    expect(preview).toMatchObject({ title: "New name", notice: null, url, moved: true });
    expect(preview.before).toEqual({ title: "Old name", notice: "May be duplicated.", url: null });
    expect(set).toMatchObject({ id: first.set.id, title: "New name", notice: null, url });
    // The same file from a new address is still something to save.
    answers.set("/elsewhere.json", { body: JSON.stringify(renamed) });
    const elsewhere = `${base}/elsewhere.json`;
    expect(await ready({ kind: "link", url: elsewhere })).toMatchObject({
      before: { url },
      upToDate: false,
    });
    // A file says nothing about the link, so the set keeps it.
    expect(await ready({ kind: "case", file: JSON.stringify(renamed) })).toMatchObject({
      url,
      before: {},
      upToDate: true,
    });
  });

  it("won't rename a spreadsheet's set to another set's title, but lets it keep a shared one", async () => {
    const sheet = (title: string, wording = "One"): StandardsSource => ({
      kind: "csv",
      title,
      file: `${HEAD}\nr1,R.1,${wording},,,`,
    });
    await save(sheet("Rename taken"));
    const { set } = await save(sheet("Rename me"));
    expect(
      await principal.standards.preview({ source: sheet("rename TAKEN"), setId: set.id }),
    ).toEqual({ kind: "problem", problem: { code: "titleTaken", detail: "Rename taken" } });
    await save(caseFile([strand], "doc-rename", "Rename me"));
    const kept = await save(sheet("Rename me", "Two"), set.id);
    expect(counts(kept.preview)).toEqual([0, 1, 0, 0, 0]);
    expect((await save(sheet("Renamed", "Two"), set.id)).preview.before).toEqual({
      title: "Rename me",
    });
  });

  it("tells two parents with one code apart by their wording", async () => {
    const parents = ["Letters", "Sounds"].map((text, i) => ({ id: `t-${i}`, code: "2", text }));
    const child = (parent: string) => ({ id: "t-c", code: "5", text: "Blend", parent });
    const { preview } = await save(caseFile([...parents, child("t-0")], "doc-twins", "Twins"));
    expect(preview.added.first[1]).toMatchObject({ code: "5", parent: "2" });
    const next = await ready(caseFile([...parents, child("t-1")], "doc-twins", "Twins"));
    expect(next.changed.first).toMatchObject([
      { parent: "2 Sounds", before: { parent: "2 Letters" } },
    ]);
  });

  it("refuses a spreadsheet whose copy with IDs would be too big to import again", async () => {
    const sheet = (rows: number): StandardsSource => ({
      kind: "csv",
      title: "Huge",
      file: [
        HEAD,
        ...Array.from({ length: rows }, (_, i) => `,H.${i},${"x".repeat(20_000)},,,`),
      ].join("\n"),
    });
    expect(await principal.standards.preview({ source: sheet(785) })).toEqual({
      kind: "problem",
      problem: { code: "tooBigWithIds" },
    });
    expect((await ready(sheet(750))).added.count).toBe(750);
  }, 60_000);

  it("reads a file at the size limit and refuses one byte more", async () => {
    // Two bytes a letter, so the limit counts bytes, not letters.
    const file = "é".repeat(MAX_STANDARDS_BYTES / 2);
    expect(await principal.standards.preview({ source: { kind: "case", file } })).toEqual({
      kind: "problem",
      problem: { code: "notJson" },
    });
    for (const source of [
      { kind: "case", file: `${file}x` },
      { kind: "csv", title: "Huge", file: `${file}x` },
    ] as const)
      expect(await code(principal.standards.preview({ source }))).toBe("BAD_REQUEST");
  }, 60_000);

  it("lets a file under the limit through when the caller escapes its Arabic", async () => {
    // Written as \u0645, a letter of two bytes takes six.
    const file = "م".repeat(6_000_000);
    const body = JSON.stringify({ source: { kind: "case", file } }).replaceAll("م", "\\u0645");
    expect(body.length).toBeGreaterThan(2 * MAX_STANDARDS_BYTES + 1024 * 1024);
    const status = async (path: string, length: number) =>
      (
        await app.request(path, {
          method: "POST",
          headers: { "content-type": "application/json", "content-length": String(length) },
          body: "{}",
        })
      ).status;
    for (const path of ["/rpc/standards/preview", "/rpc/standards/import"]) {
      expect(await status(path, body.length)).not.toBe(413);
      expect(await status(path, 2 * MAX_IMPORT_BYTES + 1024 * 1024 + 1)).toBe(413);
    }
  });

  it("says the order changes when reworded standards swap, not when others shift them", async () => {
    await save(caseFile([strand, place, round], "doc-order", "Order"));
    const next = async (...items: Item[]) =>
      (await ready(caseFile(items, "doc-order", "Order"))).moved;
    const reworded = [round, place].map((i) => ({ ...i, text: `${i.text} Again.` }));
    expect(await next(strand, ...reworded)).toBe(true);
    expect(await next(strand, round, place)).toBe(true);
    // A new one before them, and one gone.
    const first = { id: "g-0", code: "MA.5.NSO.0", text: "Count.", parent: "g-strand" };
    expect(await next(strand, first, place, round)).toBe(false);
    expect(await next(strand, round)).toBe(false);
  });

  it("refuses another set's file for this set, and leaves this one alone", async () => {
    const { set } = await save(caseFile([strand, place], "doc-now"));
    expect(
      await principal.standards.preview({
        source: caseFile([strand], "doc-2027", "Mathematics 2027-28"),
        setId: set.id,
      }),
    ).toEqual({ kind: "problem", problem: { code: "otherSet", detail: set.title } });
    expect(
      await principal.standards.preview({
        source: { kind: "csv", title: "x", file: `${HEAD}\n,A,a,,,` },
        setId: set.id,
      }),
    ).toMatchObject({ problem: { code: "otherSet" } });
    // A new framework may reuse a GUID: it is its own set, and the old one keeps its standards.
    const newer = await save(
      caseFile([{ ...strand, text: "New" }], "doc-2027", "Mathematics 2027-28"),
    );
    expect(newer.set.id).not.toBe(set.id);
    expect((await rowsOf(set.id)).get("MA.5.NSO")).toMatchObject({
      text: "Number Sense",
      retired: false,
    });
    expect(
      await code(principal.standards.preview({ source: caseFile([strand], "d"), setId: "none" })),
    ).toBe("NOT_FOUND");
  });

  it("saves thousands at once, with children in later batches than their parents", async () => {
    const many = Array.from({ length: 4_500 }, (_, i) => ({
      id: `big-${i}`,
      code: `B.${i}`,
      text: `Standard ${i}`,
      ...(i ? { parent: i % 2 ? "big-0" : `big-${i - 1}` } : {}),
    }));
    const { set, preview } = await save(caseFile(many, "doc-big", "Big"));
    expect(set.current).toBe(4_500);
    expect(preview.added).toMatchObject({ count: 4_500 });
    expect(preview.added.first).toHaveLength(50);
    const next = await save(caseFile(many.slice(0, 1), "doc-big", "Big"));
    expect(next.set).toMatchObject({ current: 1, retired: 4_499 });
  }, 60_000);

  it("turns a set off and on, for people who manage standards only", async () => {
    const setId = "standards-math";
    const active = async () =>
      (await principal.standards.sets()).find((s) => s.id === setId)?.active;
    for (const who of [DEMO.teacher, DEMO.office, DEMO.parent, DEMO.student612]) {
      expect(await code(as(who).standards.sets())).toBe("FORBIDDEN");
      expect(await code(as(who).standards.setActive({ setId, active: false }))).toBe("FORBIDDEN");
      // Refused before the server fetches anything.
      const source = { kind: "link" as const, url: `${base}/never.json` };
      expect(await code(as(who).standards.preview({ source }))).toBe("FORBIDDEN");
    }
    expect(hits).toEqual([]);
    expect(await active()).toBe(true);
    await principal.standards.setActive({ setId, active: false });
    await principal.standards.setActive({ setId, active: false });
    expect(await active()).toBe(false);
    expect(await code(principal.standards.setActive({ setId: "none", active: true }))).toBe(
      "NOT_FOUND",
    );
    const { auditEntry } = index.schoolSchema;
    const logged = await db()
      .select()
      .from(auditEntry)
      .where(inArray(auditEntry.action, ["standards.switched"]));
    expect(logged.map((e) => e.details)).toEqual([
      { title: "Mathematics (B.E.S.T.), sample", active: false },
    ]);

    // The school gives the ability to another role, and it works.
    await principal.core.saveRole({
      id: "role-office",
      name: "Office",
      abilities: ["manageStandards"],
      confirmed: true,
    });
    expect(await code(as(DEMO.office).standards.sets())).toBe("ok");
  });

  it("makes one set when a new spreadsheet is saved twice, by one person or by two at once", async () => {
    const sheet = (title: string): StandardsSource => ({
      kind: "csv",
      title,
      file: `${HEAD}\n,F,Fiqh,,5,`,
    });
    const named = async (title: string) =>
      (await principal.standards.sets()).filter((s) => s.title === title);
    // The reply is lost, so the person presses Save again.
    const source = sheet("Fiqh twice");
    const { fingerprint } = await ready(source);
    expect(await principal.standards.import({ source, fingerprint })).toMatchObject({
      kind: "saved",
    });
    const taken = { kind: "problem", problem: { code: "titleTaken", detail: "Fiqh twice" } };
    expect(await principal.standards.import({ source, fingerprint })).toEqual(taken);
    expect(await principal.standards.preview({ source: sheet("  FIQH twice ") })).toEqual(taken);
    expect(await named("Fiqh twice")).toHaveLength(1);
    // Letters stored as one character or as two look the same.
    const composed = "Ångström أصول".normalize("NFC");
    await save(sheet(composed));
    expect(await principal.standards.preview({ source: sheet(composed.normalize("NFD")) })).toEqual(
      {
        kind: "problem",
        problem: { code: "titleTaken", detail: composed },
      },
    );

    // Two people save the same preview.
    await principal.core.saveRole({
      id: "role-office",
      name: "Office",
      abilities: ["manageStandards"],
      confirmed: true,
    });
    const both = sheet("Fiqh at once");
    const same = await ready(both);
    const saved = await Promise.all(
      [DEMO.principal, DEMO.office].map((who) =>
        as(who).standards.import({ source: both, fingerprint: same.fingerprint }),
      ),
    );
    expect(saved.map((r) => r.kind).toSorted()).toEqual(["problem", "saved"]);
    expect(await named("Fiqh at once")).toHaveLength(1);

    // A CASE package has an ID of its own, so its title may repeat.
    expect((await save(caseFile([strand], "doc-fiqh", "Fiqh twice"))).set.source).toBe("case");
  });
});

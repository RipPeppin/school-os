import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "vitest";
import { type Application, parseApplication } from "../src/data/application.ts";
import { site } from "../src/data/site.ts";
import { deleteExpiredSql, insertSql, insertValues, notice, receive } from "./applications.ts";

const url = "https://site.example/api/applications";
const answers = {
  school: "Oak Test School",
  name: "Test Person",
  role: "Principal",
  email: "person@school.example",
  students: "120",
  plan: "hosted",
  note: "",
  website: "",
};
const application: Application = {
  school: "Oak Test School",
  name: "Test Person",
  role: "Principal",
  email: "person@school.example",
  students: 120,
  plan: "hosted",
  note: "",
};

/** Posts a body with stand-ins for Cloudflare, and reports the status and what was saved and sent. */
async function post(
  body: unknown,
  { headers = {}, allow = true, room = true, method = "POST" } = {},
) {
  const stored: Application[] = [];
  const notified: Application[] = [];
  const text = typeof body === "string" ? body : JSON.stringify(body);
  const response = await receive(
    new Request(url, {
      method,
      headers: {
        Origin: "https://site.example",
        "Content-Type": "application/json",
        "Content-Length": String(new TextEncoder().encode(text).length),
        ...headers,
      },
      ...(method === "POST" && { body: text }),
    }),
    {
      allow: () => Promise.resolve(allow),
      store: (a) => {
        if (room) stored.push(a);
        return Promise.resolve(room);
      },
      notify: (a) => notified.push(a),
    },
  );
  return { status: response.status, body: await response.text(), stored, notified };
}

test("saves a valid application, then sends the notice", async () => {
  const result = await post(answers);
  expect(result).toEqual({
    status: 201,
    body: "{}",
    stored: [application],
    notified: [application],
  });
});

test.each([
  ["reading", 405, answers, { method: "GET" }],
  ["another site", 403, answers, { headers: { Origin: "https://evil.example" } }],
  ["a plain HTML form", 415, answers, { headers: { "Content-Type": "text/plain" } }],
  ["no stated size", 413, answers, { headers: { "Content-Length": "" } }],
  ["a huge body", 413, { ...answers, note: "x".repeat(20_000) }, {}],
  ["too many tries", 429, answers, { allow: false }],
  ["broken JSON", 400, "{", {}],
  ["the spam trap", 400, { ...answers, website: "https://spam.example" }, {}],
  ["a missing field", 422, { ...answers, school: " " }, {}],
  ["a full day", 503, answers, { room: false }],
] as const)("refuses %s", async (_, status, body, options) => {
  const result = await post(body, options);
  expect(result).toMatchObject({ status, stored: [], notified: [] });
});

test.each([
  ["school", ""],
  ["school", "x".repeat(121)],
  ["name", 7],
  ["role", null],
  ["email", "person"],
  ["email", "a@b.example, c@d.example"],
  ["students", "0"],
  ["students", "1.5"],
  ["students", "20001"],
  ["plan", "toString"],
  ["note", "x".repeat(1001)],
] as const)("names the problem when %s is %j", (field, value) => {
  const parsed = parseApplication({ ...answers, [field]: value });
  expect(parsed.ok ? {} : Object.keys(parsed.errors)).toEqual([field]);
});

test("an answer can't add its own lines to the notice", () => {
  const parsed = parseApplication({
    ...answers,
    school: "Oak\r\nBcc: other@school.example\u202E",
    note: "Hello\r\nEmail: fake@school.example",
  });
  if (!parsed.ok) throw new Error("expected a valid application");
  const { subject, text } = notice(parsed.value);
  expect(subject).toBe("school-os application: Oak Bcc: other@school.example");
  expect(text.split("\n").filter((line) => line.startsWith("Email:"))).toEqual([
    "Email: person@school.example",
  ]);
  expect(text).toContain("\n> Email: fake@school.example");
});

test("the database takes 50 a day and deletes after 12 months", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../migrations/0001_applications.sql", import.meta.url), "utf8"));
  const insert = db.prepare(insertSql);
  const saved = Array.from({ length: 51 }, () => insert.get(...insertValues(application)));
  expect(saved.filter(Boolean)).toHaveLength(50);

  db.exec(
    "UPDATE applications SET created_at = datetime('now', '-12 months', '-1 day') WHERE id = 2",
  );
  db.exec(
    "UPDATE applications SET created_at = datetime('now', '-12 months', '+1 day') WHERE id = 1",
  );
  db.exec(deleteExpiredSql);
  const left = db.prepare("SELECT id FROM applications WHERE id <= 2").all();
  expect(left.map((row) => row["id"])).toEqual([1]);
});

test("the Worker may only write to the address the site shows", () => {
  const config = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
  expect(config).toContain(`"destination_address": "${site.contactEmail}"`);
});

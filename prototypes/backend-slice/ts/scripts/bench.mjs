// Usage: node scripts/bench.mjs  (server running on :7101, database seeded)
import autocannon from "autocannon";
import pg from "pg";

const base = "http://localhost:7101";
const res = await fetch(`${base}/api/auth/sign-in/email`, {
  method: "POST", headers: { "content-type": "application/json", origin: base },
  body: JSON.stringify({ email: "teacher-a@example.test", password: "dev-password-123" }),
});
const cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const client = new pg.Client(process.env.DATABASE_URL ?? "postgres://postgres:proto@127.0.0.1:55432/ts");
await client.connect();
const { rows } = await client.query("select id from class_section where name = 'Maths A'");
await client.end();
const url = `${base}/v1/classes/${rows[0].id}/roster`;
const one = await fetch(url, { headers: { cookie } });
console.log("roster status", one.status, (await one.json()).students.length, "students");
const r = await autocannon({ url, headers: { cookie }, amount: 1000, connections: 10 });
console.log(`1000 requests: ${r.requests.average} req/s avg, p50 ${r.latency.p50}ms, p99 ${r.latency.p99}ms, non2xx ${r.non2xx}, errors ${r.errors}`);

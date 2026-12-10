import { afterAll, describe, expect, it, vi } from "vitest";
import { describePostgres } from "./testing.ts";

const health = async () => {
  const { app } = await import("./app.ts");
  return app.fetch(new Request("http://localhost/health"));
};

describe("/health without the control database", () => {
  const saved = process.env["CONTROL_DATABASE_URL"];
  afterAll(async () => {
    await (await import("./db/index.ts")).closeAll();
    if (saved === undefined) delete process.env["CONTROL_DATABASE_URL"];
    else process.env["CONTROL_DATABASE_URL"] = saved;
    vi.resetModules();
  });

  it("answers 503, so Docker and Caddy don't send traffic", async () => {
    vi.resetModules();
    // Nothing listens on port 1, so the connection is refused at once.
    process.env["CONTROL_DATABASE_URL"] = "postgres://postgres:postgres@127.0.0.1:1/none";
    const res = await health();
    expect(res.status).toBe(503);
  }, 60_000);
});

describePostgres("/health on PostgreSQL", () => {
  afterAll(async () => (await import("./db/index.ts")).closeAll());

  it("answers 200 while the control database answers, and 503 once draining starts", async () => {
    expect((await health()).status).toBe(200);
    (await import("./app.ts")).startDraining();
    const res = await health();
    expect(res.status).toBe(503);
    expect(await res.text()).toBe("shutting down");
  });
});

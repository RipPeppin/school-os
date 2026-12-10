// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does).
import { afterAll, describe, expect, it } from "vitest";

describe.skipIf(!process.env.CONTROL_DATABASE_URL)("background jobs on PostgreSQL", () => {
  let stop: (() => Promise<void>) | undefined;
  afterAll(() => stop?.());

  it("runs a typed job and retries it after a failure", async () => {
    const { startJobs } = await import("./jobs.ts");
    const { ensureDatabase } = await import("./db/migrate.ts");
    await ensureDatabase(process.env.CONTROL_DATABASE_URL!);

    const seen: string[] = [];
    let attempts = 0;
    const done = new Promise<void>((resolve) => {
      void startJobs(process.env.CONTROL_DATABASE_URL!, {
        "test.echo": async ({ text }: { text: string }) => {
          attempts++;
          if (attempts === 1) throw new Error("first try fails");
          seen.push(text);
          resolve();
        },
      }).then((jobs) => {
        stop = () => jobs.stop();
        return jobs.send("test.echo", { text: "hello" });
      });
    });

    await done;
    expect(seen).toEqual(["hello"]);
    expect(attempts).toBe(2);
  }, 30_000);
});

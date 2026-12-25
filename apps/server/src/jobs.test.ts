// Needs PostgreSQL: set CONTROL_DATABASE_URL (CI does).
import { afterAll, expect, it, vi } from "vitest";
import { describePostgres } from "./testing.ts";

describePostgres("background jobs on PostgreSQL", () => {
  let stop: (() => Promise<void>) | undefined;
  // Queues of this run only: the control database is shared, and finished jobs stay for 7 days.
  const run = crypto.randomUUID();
  const echo = `test.echo.${run}`;
  const once = `test.once.${run}`;
  const burst = `test.burst.${run}`;
  afterAll(async () => {
    await stop?.();
    const { PgBoss } = await import("pg-boss");
    const boss = new PgBoss(process.env["CONTROL_DATABASE_URL"]!);
    await boss.start();
    try {
      for (const queue of [echo, once, burst].flatMap((q) => [q, `${q}.dead`]))
        await boss.deleteQueue(queue);
    } finally {
      await boss.stop();
    }
  });

  it("runs a typed job and retries it after a failure", async () => {
    const { startJobs } = await import("./jobs.ts");
    const { ensureDatabase } = await import("./db/migrate.ts");
    await ensureDatabase(process.env["CONTROL_DATABASE_URL"]!);

    const seen: string[] = [];
    let attempts = 0;
    const done = new Promise<void>((resolve) => {
      void startJobs(process.env["CONTROL_DATABASE_URL"]!, {
        [echo]: async ({ text }: { text: string }) => {
          attempts++;
          if (attempts === 1) throw new Error("first try fails");
          seen.push(text);
          resolve();
        },
      }).then((jobs) => {
        stop = () => jobs.stop();
        return jobs.send(echo, { text: "hello" });
      });
    });

    await done;
    expect(seen).toEqual(["hello"]);
    expect(attempts).toBe(2);
  }, 30_000);

  it("backs off notice delivery for hours, not seconds", async () => {
    const { startJobs } = await import("./jobs.ts");
    const { PgBoss } = await import("pg-boss");
    const url = process.env["CONTROL_DATABASE_URL"]!;
    const jobs = await startJobs(url, { "notice.deliver": async () => {} });
    const boss = new PgBoss(url);
    await boss.start();
    try {
      expect(await boss.getQueue("notice.deliver")).toMatchObject({
        retryLimit: 10,
        retryDelay: 30,
        retryBackoff: true,
        expireInSeconds: 900,
        deadLetter: "notice.deliver.dead",
      });
    } finally {
      await boss.stop();
      await jobs.stop();
    }
  });

  it("clears a burst of 5,000 jobs within 30 seconds", async () => {
    const { startJobs } = await import("./jobs.ts");
    const total = 5000;
    const seen = new Set<number>();
    let finish!: () => void;
    const done = new Promise<void>((resolve) => (finish = resolve));
    const jobs = await startJobs(process.env["CONTROL_DATABASE_URL"]!, {
      [burst]: async ({ n }: { n: number }) => {
        seen.add(n);
        if (seen.size === total) finish();
      },
    });
    try {
      const started = Date.now();
      await jobs.sendMany(
        burst,
        Array.from({ length: total }, (_, n) => ({ data: { n } })),
      );
      await done;
      console.log(`5,000 jobs cleared in ${Date.now() - started} ms`);
      expect([...seen].sort((a, b) => a - b)).toEqual(Array.from({ length: total }, (_, n) => n));
    } finally {
      await jobs.stop();
    }
  }, 30_000);

  it("skips a job whose ID is already queued", async () => {
    const { startJobs } = await import("./jobs.ts");
    const { PgBoss } = await import("pg-boss");
    const url = process.env["CONTROL_DATABASE_URL"]!;
    let runs = 0;
    const jobs = await startJobs(url, {
      [once]: async ({ tag }: { tag: string }) => {
        if (tag) runs++;
      },
    });
    const id = crypto.randomUUID();
    await jobs.sendMany(once, [{ id, data: { tag: "x" } }]);
    await jobs.sendMany(once, [{ id, data: { tag: "x" } }]);
    const boss = new PgBoss(url);
    await boss.start();
    try {
      await expect.poll(() => runs, { timeout: 10_000 }).toBe(1);
      await new Promise((resolve) => setTimeout(resolve, 1500));
      expect(runs).toBe(1);
    } finally {
      await boss.stop();
      await jobs.stop();
    }
  }, 30_000);

  it("moves an exhausted job to its dead-letter queue and logs no personal data", async () => {
    const { startJobs } = await import("./jobs.ts");
    const { log } = await import("./log.ts");
    const { PgBoss } = await import("pg-boss");
    const url = process.env["CONTROL_DATABASE_URL"]!;
    const errors = vi.spyOn(log, "error").mockReturnValue(true);
    // Its own queue each run: the database is shared, so a fixed name finds earlier runs' dead jobs.
    const queue = `test.doomed.${crypto.randomUUID()}`;
    const jobs = await startJobs(url, {
      [queue]: async ({ tag }: { tag: string }) => {
        throw new Error(`550 rejected ${tag}`);
      },
    });
    const boss = new PgBoss(url);
    await boss.start();
    try {
      const id = await jobs.send(queue, { tag: "mum@example.test" });
      const dead = async () => (await boss.fetch(`${queue}.dead`)) ?? [];
      await expect
        .poll(async () => (await dead()).length, { timeout: 25_000, interval: 500 })
        .toBe(1);
      const failed = await boss.getJobById(queue, id!);
      expect(failed?.state).toBe("failed");
      expect(JSON.stringify(failed?.output)).not.toContain("example.test");
      expect(errors).toHaveBeenCalledWith("job failed", expect.objectContaining({ queue }));
      expect(JSON.stringify(errors.mock.calls)).not.toContain("example.test");
    } finally {
      errors.mockRestore();
      await jobs.stop();
      await boss.deleteQueue(queue);
      await boss.deleteQueue(`${queue}.dead`);
      await boss.stop();
    }
  }, 30_000);
});

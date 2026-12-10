// Background jobs on pg-boss (ADR 0010), stored in the control database. Each job name has one
// typed handler; a handler that throws is retried, then the job is marked failed.
import { PgBoss } from "pg-boss";

// oxlint-disable-next-line typescript/no-explicit-any -- each handler declares its own data type
export type JobHandlers = Record<string, (data: any) => Promise<void>>;

export type Jobs<H extends JobHandlers> = {
  send<N extends keyof H & string>(name: N, data: Parameters<H[N]>[0]): Promise<string | null>;
  stop(): Promise<void>;
};

export const RETRY = { retryLimit: 3, retryDelay: 1 };

export async function startJobs<H extends JobHandlers>(
  connectionString: string,
  handlers: H,
): Promise<Jobs<H>> {
  const boss = new PgBoss(connectionString);
  boss.on("error", (error) => console.error("pg-boss:", error));
  await boss.start();
  for (const [name, handler] of Object.entries(handlers)) {
    await boss.createQueue(name, RETRY);
    await boss.work(name, { pollingIntervalSeconds: 0.5 }, async (jobs) => {
      for (const job of jobs) await handler(job.data);
    });
  }
  return {
    send: (name, data) => boss.send(name, data),
    stop: () => boss.stop(),
  };
}

// A transaction has one connection, and PostgreSQL runs one query on it at a time. Code that starts
// several at once there (a Promise.all of reads) makes pg 8 warn and pg 9 fail (issue 707), and it
// only happens on a transaction, so a test on a pool never shows it. This client makes every
// connection take its promise-style queries in turn, so no code can overlap them.
import { Client } from "pg";

/** A call pg answers with a callback or a query object, not a promise: pg-pool's own `pool.query` does one per checkout. */
function promiseStyle(args: unknown[]): boolean {
  const [config] = args;
  if (args.some((arg) => typeof arg === "function")) return false;
  if (typeof config !== "object" || config === null) return true;
  return (
    !("submit" in config && typeof config.submit === "function") &&
    !("callback" in config && config.callback)
  );
}

// The last promise-style query each connection was given, until it settles.
const tails = new WeakMap<object, Promise<unknown>>();

export class SerialClient extends Client {}

// Through the prototype, so the lookup of pg's own `query` stays dynamic (a test may wrap it).
Reflect.set(SerialClient.prototype, "query", function (this: SerialClient, ...args: unknown[]) {
  const send = () => Reflect.apply(Reflect.get(Client.prototype, "query"), this, args);
  if (this.pipeline || !promiseStyle(args)) return send();
  const tail = tails.get(this);
  const result: Promise<unknown> = tail ? tail.then(send) : send();
  // A failed query must not stop the next one, and its error goes only to its own caller.
  const settle = () => {
    if (tails.get(this) === mine) tails.delete(this);
  };
  const mine: Promise<unknown> = result.then(settle, settle);
  tails.set(this, mine);
  return result;
});

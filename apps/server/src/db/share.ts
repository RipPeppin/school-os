// One query for many requests that ask at the same moment (issue 696): a class opening the same
// screen. Nothing is cached: a query starts only after every caller it answers has asked, so each
// gets data at least as new as its own request, a change it just saved included.

import { PgTransaction } from "drizzle-orm/pg-core";

/** The most IDs one query asks for, so a queue behind a slow read can't grow one statement without end. */
export const MAX_BATCH = 500;

// A transaction has one connection, which runs one query at a time (pg 9 refuses a second), so its
// reads take turns even when their arguments differ.
const inTurn = new WeakMap<object, Promise<unknown>>();
function onConnection<T>(db: object, run: () => Promise<T>): Promise<T> {
  if (!(db instanceof PgTransaction)) return run();
  const next = (inTurn.get(db) ?? Promise.resolve()).then(run);
  inTurn.set(
    db,
    next.catch(() => undefined),
  );
  return next;
}

/**
 * Two queries at once on a pool, one after the other in a transaction: `b` must not have started yet,
 * as a query builder or a loader's answer to `a` hasn't.
 */
export async function both<A, B>(
  db: object,
  a: PromiseLike<A>,
  b: PromiseLike<B>,
): Promise<[A, B]> {
  if (db instanceof PgTransaction) return [await a, await b];
  return Promise.all([a, b]);
}

/** PostgreSQL refused a value it was given (class 22), such as a NUL byte in an ID. */
function badValue(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ("code" in error && typeof error.code === "string" && error.code.startsWith("22")) return true;
  return "cause" in error && badValue(error.cause);
}

/** Frozen all the way down: requests share these rows, so changing one in place must fail. */
function frozen<T>(value: T): T {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(frozen);
  }
  return value;
}

/** One read for these IDs, in queries of at most MAX_BATCH: what each ID gets, or its failure. */
async function readEach<Id, Out>(ids: Id[], read: (chunk: Id[]) => Promise<(id: Id) => Out>) {
  const answers = new Map<Id, () => Out>();
  const answer = async (chunk: Id[]) => {
    try {
      const pick = await read(chunk);
      for (const id of chunk) answers.set(id, () => pick(id));
    } catch (error) {
      // Someone's ID is one the database refuses: read each alone, so only that caller fails.
      if (chunk.length > 1 && badValue(error)) {
        // oxlint-disable-next-line no-await-in-loop -- one query at a time, after a failure
        for (const id of chunk) await answer([id]);
      } else
        for (const id of chunk)
          answers.set(id, () => {
            throw error;
          });
    }
  };
  for (let start = 0; start < ids.length; start += MAX_BATCH)
    // oxlint-disable-next-line no-await-in-loop -- one query at a time is the point of the cap
    await answer(ids.slice(start, start + MAX_BATCH));
  return answers;
}

/**
 * `load` reads for many IDs at once and says what each one gets. Calls with the same `rest` arguments
 * on the same database (or transaction) that arrive while such a read is running share the next one.
 *
 * `load` must not wait on another shared read (in a transaction they take turns, so it would wait on
 * itself), and it must depend on nothing but its arguments, and `rest` must be plain JSON (no Set or Map):
 * together they decide who may share an answer. Declare it at module level, never inside a request.
 */
export function batched<Db extends object, Id, Rest extends unknown[], Out>(
  load: (db: Db, ids: Id[], ...rest: Rest) => Promise<(id: Id) => Out>,
): (db: Db, id: Id, ...rest: Rest) => Promise<Out> {
  type Lane = {
    next?: { ids: Set<Id>; done: Promise<Map<Id, () => Out>> };
    after: Promise<unknown>;
  };
  const byDb = new WeakMap<Db, Map<string, Lane>>();
  return (db, id, ...rest) => {
    let lanes = byDb.get(db);
    if (!lanes) byDb.set(db, (lanes = new Map()));
    const key = JSON.stringify(rest);
    let lane = lanes.get(key);
    if (!lane) lanes.set(key, (lane = { after: Promise.resolve() }));
    let turn = lane.next;
    if (!turn) {
      const ids = new Set<Id>();
      const current = lane;
      // After the read now running, and after this tick's other callers have joined.
      const done = current.after
        .then(() => new Promise((resolve) => setImmediate(resolve)))
        .then(() => {
          delete current.next;
          return readEach([...ids], (chunk) => onConnection(db, () => load(db, chunk, ...rest)));
        });
      turn = current.next = { ids, done };
      const settled = () => {
        if (!current.next && current.after === after) lanes.delete(key);
      };
      const after: Promise<void> = done.then(settled, settled);
      current.after = after;
    }
    turn.ids.add(id);
    return turn.done.then((answers) => {
      const answer = answers.get(id);
      if (!answer) throw new Error("A shared read lost a caller.");
      return answer();
    });
  };
}

/**
 * The same for a read that is one answer for everyone who asks with these arguments. The answer is
 * frozen all the way down, so a caller that changes it in place fails instead of changing another's.
 */
export function shared<Db extends object, Args extends unknown[], Out>(
  read: (db: Db, ...args: Args) => Promise<Out>,
): (db: Db, ...args: Args) => Promise<Out> {
  const run = batched(async (db: Db, _ids: null[], ...args: Args) => {
    const value = frozen(await read(db, ...args));
    return () => value;
  });
  return (db, ...args) => run(db, null, ...args);
}

/** The rows of a batched read, by the ID each belongs to; an ID with none gets an empty list. */
export function byId<Id, Row>(rows: Row[], idOf: (row: Row) => Id) {
  const groups = new Map<Id, Row[]>();
  for (const row of rows) {
    // Two callers that ask for one ID get the same rows.
    frozen(row);
    const id = idOf(row);
    const list = groups.get(id);
    if (list) list.push(row);
    else groups.set(id, [row]);
  }
  // A copy each time: two callers that asked for the same ID don't share an array.
  return (id: Id): Row[] => [...(groups.get(id) ?? [])];
}

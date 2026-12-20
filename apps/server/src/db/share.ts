// One query for many requests that ask at the same moment (issue 696): a class opening the same
// screen. Nothing is cached: a query starts only after every caller it answers has asked, so each
// gets data at least as new as its own request, a change it just saved included.

type Turn<Id, Out> = { ids: Set<Id>; done: Promise<(id: Id) => Out> };

/**
 * `load` reads for many IDs at once and says what each one gets. Calls with the same `rest` arguments
 * on the same database (or transaction) that arrive while such a read is running share the next one.
 *
 * `load` must depend on nothing but its arguments, and `rest` must be plain JSON (no Set or Map):
 * together they decide who may share an answer. Declare it at module level, never inside a request.
 */
export function batched<Db extends object, Id, Rest extends unknown[], Out>(
  load: (db: Db, ids: Id[], ...rest: Rest) => Promise<(id: Id) => Out>,
): (db: Db, id: Id, ...rest: Rest) => Promise<Out> {
  const byDb = new WeakMap<Db, Map<string, { next?: Turn<Id, Out>; after: Promise<unknown> }>>();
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
          return load(db, [...ids], ...rest);
        });
      turn = current.next = { ids, done };
      const settled = () => {
        if (!current.next && current.after === after) lanes.delete(key);
      };
      const after: Promise<void> = done.then(settled, settled);
      current.after = after;
    }
    turn.ids.add(id);
    return turn.done.then((pick) => pick(id));
  };
}

/**
 * The same for a read that is one answer for everyone who asks with these arguments. Arrays are
 * frozen: callers share them, so sorting or adding in place must fail rather than change another's.
 */
export function shared<Db extends object, Args extends unknown[], Out>(
  read: (db: Db, ...args: Args) => Promise<Out>,
): (db: Db, ...args: Args) => Promise<Out> {
  const run = batched(async (db: Db, _ids: null[], ...args: Args) => {
    const value = await read(db, ...args);
    if (Array.isArray(value)) Object.freeze(value);
    return () => value;
  });
  return (db, ...args) => run(db, null, ...args);
}

/** The rows of a batched read, by the ID each belongs to; an ID with none gets an empty list. */
export function byId<Id, Row>(rows: Row[], idOf: (row: Row) => Id) {
  const groups = new Map<Id, Row[]>();
  for (const row of rows) {
    const id = idOf(row);
    const list = groups.get(id);
    if (list) list.push(row);
    else groups.set(id, [row]);
  }
  // A copy each time: two callers that asked for the same ID don't share an array.
  return (id: Id): Row[] => [...(groups.get(id) ?? [])];
}

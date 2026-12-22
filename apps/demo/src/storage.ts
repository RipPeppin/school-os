// The visitor's own copy of the school, kept in their browser until they start over.
import data from "../.data/data.json";

// Bytes, not a Blob, which Safari refuses to store in a private window.
type Saved = { version: string; school: ArrayBuffer; cookies: [string, string][]; now: number };

const KEY = "school";
const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.addEventListener("success", () => resolve(request.result));
    request.addEventListener("error", () => reject(request.error ?? new Error("Storage failed.")));
  });

async function store(mode: IDBTransactionMode) {
  const opening = indexedDB.open("school-os-demo", 1);
  opening.addEventListener("upgradeneeded", () => opening.result.createObjectStore("saved"));
  const db = await done(opening);
  const transaction = db.transaction("saved", mode);
  transaction.addEventListener("complete", () => db.close());
  return transaction.objectStore("saved");
}

/** The saved school, unless there is none, it is from an older demo, or storage is blocked. */
export async function load(): Promise<Saved | undefined> {
  try {
    const saved: Saved | undefined = await done((await store("readonly")).get(KEY));
    return saved?.version === data.version ? saved : undefined;
  } catch {
    return undefined;
  }
}

/** Best effort: without storage (a private window, a full disk) the demo lasts until it is closed. */
export async function save(saved: Omit<Saved, "version">) {
  try {
    await done((await store("readwrite")).put({ ...saved, version: data.version }, KEY));
  } catch {
    // Not saved; the demo goes on.
  }
}

export const forget = async () => {
  await done((await store("readwrite")).delete(KEY));
};

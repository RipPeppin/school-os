// The Node globals apps/server and its packages expect.
export class Bytes extends Uint8Array {
  override toString(encoding = "utf8") {
    if (encoding === "hex") return [...this].map((b) => b.toString(16).padStart(2, "0")).join("");
    if (encoding === "utf8") return new TextDecoder().decode(this);
    const base64 = btoa(Array.from(this, (b) => String.fromCodePoint(b)).join(""));
    return encoding === "base64"
      ? base64
      : base64.replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  }
}

const fromBase64 = (value: string) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0));

/** Call this before the server loads: it reads some of them while it does. */
export function installNodeGlobals() {
  const print = { write: () => true };
  Object.assign(globalThis, {
    Buffer: {
      from: (value: string | ArrayLike<number>, encoding?: string) =>
        new Bytes(
          typeof value !== "string"
            ? value
            : encoding?.startsWith("base64")
              ? fromBase64(value)
              : new TextEncoder().encode(value),
        ),
      byteLength: (value: string) => new TextEncoder().encode(value).length,
      isBuffer: (value: unknown) => value instanceof Bytes,
    },
    // Development is the server's mode for the fake school: it allows signing in as any of its people.
    process: { env: { NODE_ENV: "development" }, stdout: print, stderr: print },
    setImmediate: (run: () => void) => setTimeout(run),
  });
  // Node's timers have unref(); a browser's are plain numbers.
  // oxlint-disable-next-line no-extend-native -- only in the demo's worker, which runs nothing but the server
  Object.defineProperty(Number.prototype, "unref", {
    value(this: number) {
      return this;
    },
  });
  // Firefox has no Request.body, which Better Auth looks at before it reads one.
  if (!("body" in Request.prototype))
    Object.defineProperty(Request.prototype, "body", {
      get(this: Request) {
        if (["GET", "HEAD"].includes(this.method)) return null;
        const read = () => this.arrayBuffer();
        return new ReadableStream(
          {
            async pull(stream) {
              stream.enqueue(new Uint8Array(await read()));
              stream.close();
            },
          },
          // Nothing is read until someone asks: most callers only check that there is a body.
          { highWaterMark: 0 },
        );
      },
    });
}

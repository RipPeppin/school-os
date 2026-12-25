/**
 * A browser hides cookies from scripts: it drops `Cookie` from a request and `Set-Cookie` from a
 * response made in one. The server signs people in with both, so its session cookie is kept here,
 * and `Headers` answers with it. Only the worker the server runs in is changed.
 */
export function keepCookies(saved: [string, string][]) {
  const jar = new Map(saved);
  const keep = (cookie: string) => {
    const [pair = "", ...attributes] = cookie.split(";");
    const at = pair.indexOf("=");
    const gone = attributes.some((a) => /^\s*max-age=0\s*$/i.test(a));
    if (gone) jar.delete(pair.slice(0, at));
    else jar.set(pair.slice(0, at), pair.slice(at + 1));
  };
  // oxlint-disable-next-line typescript/unbound-method -- each is called on a Headers below
  const { append, get, set } = Headers.prototype;
  Object.assign(Headers.prototype, {
    append(this: Headers, name: string, value: string) {
      if (name.toLowerCase() === "set-cookie") keep(value);
      append.call(this, name, value);
    },
    set(this: Headers, name: string, value: string) {
      if (name.toLowerCase() === "set-cookie") keep(value);
      set.call(this, name, value);
    },
    get(this: Headers, name: string) {
      const key = name.toLowerCase();
      if (key === "cookie" && jar.size) return [...jar].map((pair) => pair.join("=")).join("; ");
      // Scripts can't set this one either; the server refuses a change from another origin.
      if (key === "origin") return ORIGIN;
      return get.call(this, name);
    },
  });
  return { cookies: () => [...jar] };
}

/** The host name the seed registers the fake school under (apps/server/src/db/seed.ts). */
export const ORIGIN = "http://localhost";

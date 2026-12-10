// Guards against forged and abusive requests (issue 212): origin checks and rate limits.
import { createHash } from "node:crypto";

/**
 * Is this a browser request from another origin, a sibling subdomain included? Requests without
 * either header come from calendar apps, scripts and tests, which can't carry a victim's cookies.
 */
export function crossOrigin(headers: Headers, url: string, dev: boolean) {
  const site = headers.get("sec-fetch-site");
  if (site) return site !== "same-origin" && site !== "none";
  const origin = headers.get("origin");
  // Development's Vite proxy rewrites Host, so only Sec-Fetch-Site counts there.
  if (!origin || dev) return false;
  // Host, not origin: behind Caddy the server sees plain http for an https page.
  return URL.parse(origin)?.host !== new URL(url).host;
}

/**
 * A fixed-window counter per key: true while the key has made at most `limit` calls this window.
 * shortcut: held in this process's memory, which fits one server process per install; move it to
 * PostgreSQL if the server ever runs as several processes.
 */
export function rateLimit(limit: number, windowMs: number, now = Date.now) {
  const windows = new Map<string, { count: number; endsAt: number }>();
  return (key: string) => {
    const at = now();
    // Forget finished windows now and then, so many one-off keys can't grow the map forever.
    if (windows.size > 10_000) for (const [k, w] of windows) if (w.endsAt <= at) windows.delete(k);
    const current = windows.get(key);
    if (!current || current.endsAt <= at) {
      windows.set(key, { count: 1, endsAt: at + windowMs });
      return true;
    }
    current.count += 1;
    return current.count <= limit;
  };
}

/**
 * The caller's address. Caddy (Caddyfile) sets X-Forwarded-For to the address it saw, the last entry.
 * shortcut: trusts the header, so a server reached without Caddy lets callers pick their own key.
 */
export const clientIp = (headers: Headers) =>
  headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "direct";

/** CSP sources for index.html's inline scripts (the theme boot script), so no other inline script runs. */
export const inlineScriptHashes = (html: string) =>
  [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    ([, body = ""]) => `'sha256-${createHash("sha256").update(body).digest("base64")}'`,
  );

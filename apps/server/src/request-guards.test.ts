import { createHash } from "node:crypto";
import { expect, it } from "vitest";
import { clientIp, crossOrigin, inlineScriptHashes, rateLimit } from "./request-guards.ts";

const url = "http://school.example/rpc/core/me";
const headers = (h: Record<string, string>) => new Headers(h);

it("trusts Sec-Fetch-Site first, then compares the Origin host outside development", () => {
  expect(crossOrigin(headers({ "sec-fetch-site": "same-origin" }), url, false)).toBe(false);
  expect(crossOrigin(headers({ "sec-fetch-site": "none" }), url, false)).toBe(false);
  expect(crossOrigin(headers({ "sec-fetch-site": "same-site" }), url, false)).toBe(true);
  expect(crossOrigin(headers({ "sec-fetch-site": "cross-site" }), url, true)).toBe(true);
  // Behind Caddy the page is https and the request the server sees is http.
  expect(crossOrigin(headers({ origin: "https://school.example" }), url, false)).toBe(false);
  expect(crossOrigin(headers({ origin: "https://evil.school.example" }), url, false)).toBe(true);
  expect(crossOrigin(headers({ origin: "null" }), url, false)).toBe(true);
  // Vite's proxy rewrites Host in development.
  expect(crossOrigin(headers({ origin: "http://100.1.2.3:5173" }), url, true)).toBe(false);
  // Calendar apps, scripts and tests send neither.
  expect(crossOrigin(headers({}), url, false)).toBe(false);
});

it("allows `limit` calls per key per window", () => {
  let now = 0;
  const allow = rateLimit(2, 1000, () => now);
  expect([allow("a"), allow("a"), allow("a"), allow("b")]).toEqual([true, true, false, true]);
  now = 1000;
  expect(allow("a")).toBe(true);
});

it("takes the address Caddy added, last in X-Forwarded-For", () => {
  expect(clientIp(headers({ "x-forwarded-for": "6.6.6.6, 1.2.3.4" }))).toBe("1.2.3.4");
  expect(clientIp(headers({}))).toBe("direct");
});

it("hashes inline scripts only", () => {
  const body = "(() => {})();";
  const hash = createHash("sha256").update(body).digest("base64");
  expect(
    inlineScriptHashes(`<script>${body}</script><script type="module" src="/a.js"></script>`),
  ).toEqual([`'sha256-${hash}'`]);
});

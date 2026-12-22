// Fetches the CASE package behind a link someone pasted (issue 606). The server makes the request, so a
// link could point it at the school's own network: every address, a redirect's too, passes the checks
// webhooks use, on the name and again on what DNS answers at the moment of connecting.
import { isPrivateEndpoint, MAX_IMPORT_BYTES, type StandardsProblem } from "@school-os/contract";
import { type IncomingMessage, request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { OUTSIDE_CALL_TIMEOUT_MS } from "./notifications.ts";
import { publicOnly } from "./webhooks.ts";

const MAX_REDIRECTS = 3;
/** Which addresses are refused. Only tests pass their own, to reach a stub on this machine. */
export type LinkGuard = {
  isPrivate: (url: string) => boolean;
  lookup: typeof publicOnly;
  timeoutMs: number;
  maxBytes: number;
};
const strict: LinkGuard = {
  isPrivate: isPrivateEndpoint,
  lookup: publicOnly,
  timeoutMs: OUTSIDE_CALL_TIMEOUT_MS,
  maxBytes: MAX_IMPORT_BYTES,
};

const get = (url: URL, lookup: LinkGuard["lookup"], signal: AbortSignal) =>
  new Promise<IncomingMessage>((resolve, reject) => {
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    // Its own connection: a pooled one was checked for an earlier request, not this one.
    send(url, { headers: { accept: "application/json" }, agent: false, lookup, signal }, resolve)
      .on("error", reject)
      .end();
  });

/** The link's text, or why it can't be read. The other server's own message is never passed on. */
export async function readLink(
  link: string,
  guard: LinkGuard = strict,
): Promise<{ text: string } | { problem: StandardsProblem }> {
  // One limit for the whole read, redirects and body included.
  const signal = AbortSignal.timeout(guard.timeoutMs);
  let res: IncomingMessage | undefined;
  try {
    let url = new URL(link);
    // The link is stored and exported, so it can't carry a password.
    if (url.username || url.password) return { problem: { code: "linkLogin" } };
    for (let hops = 0; ; hops++) {
      if (!/^https?:$/.test(url.protocol)) return { problem: { code: "linkFailed" } };
      if (guard.isPrivate(url.href)) return { problem: { code: "linkPrivate" } };
      // oxlint-disable-next-line no-await-in-loop -- each address comes from the answer before it
      res = await get(url, guard.lookup, signal);
      const status = res.statusCode ?? 0;
      if (status >= 200 && status < 300) break;
      const next = res.headers.location;
      if (status < 300 || status >= 400 || !next)
        return { problem: { code: "linkStatus", detail: String(status) } };
      if (hops === MAX_REDIRECTS) return { problem: { code: "linkFailed" } };
      res.destroy();
      url = new URL(next, url);
    }
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res) {
      if (!Buffer.isBuffer(chunk)) continue;
      size += chunk.length;
      if (size > guard.maxBytes) return { problem: { code: "linkTooBig" } };
      chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks);
    try {
      return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes) };
    } catch {
      return { problem: { code: "linkNotUtf8" } };
    }
  } catch (error) {
    const refused = error instanceof Error && "code" in error && error.code === "EPRIVATE";
    return { problem: { code: refused ? "linkPrivate" : "linkFailed" } };
  } finally {
    res?.destroy();
  }
}

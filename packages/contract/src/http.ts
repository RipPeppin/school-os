import { createORPCClient, DynamicLink, type ClientLink } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ApiClient } from "./index.ts";

const child = (node: unknown, key: string): unknown =>
  (typeof node === "object" || typeof node === "function") && node !== null
    ? Reflect.get(node, key)
    : undefined;

/**
 * A client for the school-os server at `url` (its /rpc endpoint). Procedures named in `served`,
 * such as "core.roster", go to the server; the rest go to `fallback` until their module moves over.
 */
export function createServerClient(options: {
  url: string;
  served: readonly string[];
  fallback: ApiClient;
  /** shortcut: the View as person, trusted by a development server only, until sign-in (issue 109). */
  getViewerId: () => string;
}): ApiClient {
  const served = new Set(options.served);
  const http = new RPCLink({
    url: options.url,
    headers: () => ({ "x-viewer-id": options.getViewerId() }),
  });
  const local: ClientLink<object> = {
    call: async (path, input, callOptions) => {
      const procedure = path.reduce<unknown>(child, options.fallback);
      if (typeof procedure !== "function") throw new Error(`No procedure ${path.join(".")}`);
      return Reflect.apply(procedure, undefined, [input, callOptions]) as unknown;
    },
  };
  return createORPCClient(
    new DynamicLink((_, path) => (served.has(path.join(".")) ? http : local)),
  );
}

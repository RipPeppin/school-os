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
  /**
   * The View as person. Before a call, the client signs in as them with the server's development
   * picker (`/auth/dev/sign-in`, development servers only) whenever they change.
   */
  getViewerId: () => string;
}): ApiClient {
  const served = new Set(options.served);
  const rpc = new RPCLink({ url: options.url });
  const signInUrl = new URL("/auth/dev/sign-in", options.url);
  let signedInAs: Promise<void> | undefined;
  let signedInId: string | undefined;
  const http: ClientLink<object> = {
    call: async (path, input, callOptions) => {
      const personId = options.getViewerId();
      if (personId !== signedInId) {
        signedInId = personId;
        signedInAs = fetch(signInUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ personId }),
        }).then(() => undefined);
      }
      await signedInAs;
      return rpc.call(path, input, callOptions);
    },
  };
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

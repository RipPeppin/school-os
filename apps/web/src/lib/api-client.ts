// The web app's choice of API client (AGENTS.md: apps/web owns it). The only file in apps/web that
// imports oRPC; .oxlintrc.json allows it here.
import { createORPCClient, DynamicLink, type ClientLink } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { ApiClient, Contract } from "@school-os/contract";

/** Every procedure's dotted path, such as "core.roster", so a typo in `served` fails `tsc`. */
export type ProcedurePath<T = Contract, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends { "~orpc": unknown }
    ? `${P}${K}`
    : ProcedurePath<T[K], `${P}${K}.`>;
}[keyof T & string];

const child = (node: unknown, key: string): unknown =>
  (typeof node === "object" || typeof node === "function") && node !== null
    ? Reflect.get(node, key)
    : undefined;

/**
 * A client for the school-os server at `url` (its /rpc endpoint). Procedures named in `served` go to
 * the server; the rest go to `fallback` until their module moves over.
 */
export function createServerClient(options: {
  url: string;
  served: readonly ProcedurePath[];
  fallback: ApiClient;
  /**
   * The View as person. Before a call, the client signs in as them with the server's development
   * picker (`/auth/dev/sign-in`, development servers only) whenever they change.
   */
  getViewerId: () => string;
}): ApiClient {
  const served = new Set<string>(options.served);
  const rpc = new RPCLink({ url: options.url });
  const signInUrl = new URL("/auth/dev/sign-in", options.url);
  let signedInAs: Promise<void> | undefined;
  let signedInId: string | undefined;
  const signIn = async (personId: string) => {
    const res = await fetch(signInUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ personId }),
    });
    if (!res.ok) throw new Error(`Couldn't sign in as ${personId} (${res.status}).`);
  };
  const http: ClientLink<object> = {
    call: async (path, input, callOptions) => {
      const personId = options.getViewerId();
      if (personId !== signedInId) {
        signedInId = personId;
        signedInAs = signIn(personId).catch((error: unknown) => {
          signedInId = undefined; // The next call tries again.
          throw error;
        });
      }
      // A failed sign-in fails the call instead of sending it as whoever was signed in before.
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

import { createORPCClient } from "@orpc/client";
import { RPCLink } from "@orpc/client/fetch";
import type { RouterClient } from "@orpc/server";
import type { Router } from "./router.js";

export function makeClient(url: string, opts: { headers?: () => Record<string, string>; fetch?: typeof fetch } = {}) {
  const link = new RPCLink({ url, headers: opts.headers, fetch: opts.fetch });
  return createORPCClient<RouterClient<Router>>(link);
}

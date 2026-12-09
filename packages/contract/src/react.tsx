import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { createContext, use, useMemo, type ReactNode } from "react";
import type { ApiClient } from "./index.ts";

function createUtils(client: ApiClient) {
  return createTanstackQueryUtils(client);
}

type ApiUtils = ReturnType<typeof createUtils>;

const ApiContext = createContext<ApiUtils | null>(null);

/** The app picks the client (fake data in development, HTTP later); modules never do. */
export function ApiProvider({ client, children }: { client: ApiClient; children: ReactNode }) {
  const utils = useMemo(() => createUtils(client), [client]);
  return <ApiContext value={utils}>{children}</ApiContext>;
}

/** For module data hooks only. Screens call hooks such as useRoster(), never this. */
export function useApi(): ApiUtils {
  const api = use(ApiContext);
  if (!api) throw new Error("useApi() needs an <ApiProvider> above it.");
  return api;
}

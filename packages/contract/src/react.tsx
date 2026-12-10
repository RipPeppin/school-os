import { createTanstackQueryUtils } from "@orpc/tanstack-query";
import { createContext, use, useMemo, useSyncExternalStore, type ReactNode } from "react";
import type { ApiClient } from "./index.ts";

function createUtils(client: ApiClient) {
  return createTanstackQueryUtils(client);
}

type ApiUtils = ReturnType<typeof createUtils>;

/** The school's file storage (POST /files on the server). */
export type FileStore = {
  upload: (file: File) => Promise<{ key: string }>;
  /** Where a stored file downloads from; undefined when there is nowhere to fetch it (fake data). */
  url: (key: string) => string | undefined;
};

/** Fake data keeps no bytes: uploads get a key so screens work, and nothing downloads. */
const everywhere = () => true;

const noStorage: FileStore = {
  upload: async () => ({ key: `fake-${crypto.randomUUID()}` }),
  url: () => undefined,
};

/** Changes saved on this device that wait to be sent: the offline queue (ADR 0003). */
export type PendingChanges = {
  subscribe: (onChange: () => void) => () => void;
  /** The same array until it changes. */
  get: () => readonly { path: string; input: unknown }[];
};
const noChanges: readonly { path: string; input: unknown }[] = [];
const nothingPending: PendingChanges = { subscribe: () => () => {}, get: () => noChanges };

type Context = {
  utils: ApiUtils;
  files: FileStore;
  available: (path: string) => boolean;
  pending: PendingChanges;
};
const ApiContext = createContext<Context | null>(null);

/** The app picks the client (fake data in development, HTTP later); modules never do. */
export function ApiProvider({
  client,
  files = noStorage,
  available = everywhere,
  pending = nothingPending,
  children,
}: {
  client: ApiClient;
  files?: FileStore | undefined;
  /** Whether the server serves the screen at a route path, so screens can hide links to it. */
  available?: ((path: string) => boolean) | undefined;
  pending?: PendingChanges | undefined;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({ utils: createUtils(client), files, available, pending }),
    [client, files, available, pending],
  );
  return <ApiContext value={value}>{children}</ApiContext>;
}

function useApiContext() {
  const api = use(ApiContext);
  if (!api) throw new Error("useApi() needs an <ApiProvider> above it.");
  return api;
}

/** For module data hooks only. Screens call hooks such as useRoster(), never this. */
export function useApi(): ApiUtils {
  return useApiContext().utils;
}

/** For module data hooks only: upload to and link to the school's file storage. */
export function useFiles(): FileStore {
  return useApiContext().files;
}

/** For module data hooks only: tells whether the server serves the screen at a route path, such as "/alerts". */
export function useScreenAvailable(): (path: string) => boolean {
  return useApiContext().available;
}

/**
 * For module data hooks only: the inputs of changes to `path` (such as "attendance.take") saved on
 * this device and not yet sent, so a screen keeps showing them until the server has them. Unknown
 * data from storage: parse it before use.
 */
export function usePendingChanges(path: string): readonly unknown[] {
  const { pending } = useApiContext();
  const changes = useSyncExternalStore(pending.subscribe, pending.get, pending.get);
  return changes.flatMap((c) => (c.path === path ? [c.input] : []));
}

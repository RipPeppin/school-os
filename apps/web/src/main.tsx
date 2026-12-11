import "@school-os/ui/globals.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { ApiProvider } from "@school-os/contract/react";
import { Toaster, toast } from "@school-os/ui/components/toast";
import { RootErrorBoundary } from "./components/app-error.tsx";
import { storedViewerId, storeViewerId, viewerFromUrl } from "./core/hooks.ts";
import { retryQuery } from "@school-os/contract";
import { createServerClient, isSignedOut } from "./lib/api-client.ts";
import { pendingChanges, sessionEnded, startOfflineQueue } from "./lib/device.ts";
import { browserStorage } from "./lib/offline-queue.ts";
import { served } from "./lib/served.ts";
import i18n from "./lib/i18n.ts";
import { screenUnavailable } from "./menu.ts";
import { router } from "./router.tsx";

// Fake data answers by default. With VITE_API=server the procedures below come from the school-os
// server, and in development the rest still come from fake data until their module moves over
// (issue 108). A production build with VITE_API=server (the Docker image) is a real school: every
// call goes to the server as the signed-in person, and fake data is never loaded.
const useServer = import.meta.env.VITE_API === "server";
const live = useServer && import.meta.env.PROD;
// Loaded as its own chunk so the generator never weighs down the app code.
const fakeData = live ? undefined : await import("@school-os/fake-data");
// Development only: ?languages=en opens the fake school as English-only (docs/development.md).
const englishOnly = new URLSearchParams(location.search).get("languages") === "en";
// Development only: ?as=<personId> picks the View as person, as the account menu does. A real school
// (live) never loads fake data, so the parameter does nothing there.
const viewAs = fakeData && viewerFromUrl(location.search);
if (viewAs) storeViewerId(viewAs);
const queryClient = new QueryClient({
  defaultOptions: {
    // Only a network or server failure is worth retrying; signed out, forbidden or not found is final.
    queries: { staleTime: 30_000, retry: retryQuery },
    // Run changes even when the browser says it is offline: a queueable change then waits in the
    // offline queue and the screen says so, and any other change fails with a message. By default
    // TanStack Query pauses them, leaving the button busy and the change only in memory.
    mutations: { networkMode: "always" },
  },
});
const fake = fakeData?.createFakeClient({ getViewerId: storedViewerId, englishOnly });
const server = useServer
  ? createServerClient({
      url: `${location.origin}/rpc`,
      served,
      fallback: fake,
      getViewerId: fakeData && (() => storedViewerId() ?? fakeData.DEMO.teacher),
      storage: browserStorage,
      onSignedOut: () => sessionEnded(queryClient),
      // Screens then show what the server saved before the change leaves the queue.
      onSent: () => queryClient.invalidateQueries(),
    })
  : undefined;
if (server) startOfflineQueue(server.queue);
const client = server?.client ?? fake;
if (!client) throw new Error("No API client.");
const screenAvailable = (path: string) => !screenUnavailable(path);
// The server's file storage; fake data keeps none (ApiProvider's default).
const files = useServer
  ? {
      upload: async (file: File) => {
        // The body is the file itself, so the server can stream it instead of parsing a form.
        const res = await fetch("/files", {
          method: "POST",
          body: file,
          headers: { "content-type": file.type || "application/octet-stream" },
          credentials: "include",
        });
        const json: unknown = await res.json();
        const key = json && typeof json === "object" ? Reflect.get(json, "key") : undefined;
        if (!res.ok || typeof key !== "string") throw new Error(`Upload failed (${res.status})`);
        return { key };
      },
      url: (key: string) => `/files/${encodeURIComponent(key)}`,
    }
  : undefined;

// A deploy replaced the files this tab was built against: offer a reload, once.
let reloadOffered = false;
window.addEventListener("vite:preloadError", () => {
  if (reloadOffered) return;
  reloadOffered = true;
  toast.add({
    title: i18n.t("newVersion.title"),
    description: i18n.t("newVersion.description"),
    duration: Infinity,
    action: { label: i18n.t("newVersion.reload"), onAction: () => location.reload() },
  });
});

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root, {
  // React logs every error a boundary catches. Signed out is how the sign-in screen opens, not a fault.
  onCaughtError: (error) => {
    if (!isSignedOut(error)) reportError(error);
  },
}).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <RootErrorBoundary>
        <ApiProvider
          client={client}
          files={files}
          available={screenAvailable}
          pending={pendingChanges}
        >
          <QueryClientProvider client={queryClient}>
            <Toaster>
              <RouterProvider router={router} />
            </Toaster>
          </QueryClientProvider>
        </ApiProvider>
      </RootErrorBoundary>
    </I18nextProvider>
  </StrictMode>,
);

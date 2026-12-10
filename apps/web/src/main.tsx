import "@school-os/ui/globals.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { ApiProvider } from "@school-os/contract/react";
import { Toaster } from "@school-os/ui/components/toast";
import { storedViewerId } from "./core/hooks.ts";
import { createServerClient } from "./lib/api-client.ts";
import { startOfflineQueue } from "./lib/device.ts";
import i18n from "./lib/i18n.ts";
import { router } from "./router.tsx";

// Fake data answers by default. With VITE_API=server the procedures below come from the school-os
// server, and the rest still come from fake data until their module moves over (issue 108).
// Loaded as its own chunk so the generator never weighs down the app code.
const { createFakeClient, DEMO } = await import("@school-os/fake-data");
const fake = createFakeClient({ getViewerId: storedViewerId });
const server =
  import.meta.env.VITE_API === "server"
    ? createServerClient({
        url: `${location.origin}/rpc`,
        served: [
          "core.me",
          "core.viewers",
          "core.setLanguage",
          "core.sections",
          "core.roster",
          "core.grantCover",
          "core.teachers",
          "core.inbox",
          "core.savePushSubscription",
          "attendance.forStudent",
          "attendance.sectionToday",
          "attendance.take",
          "attendance.absencesToday",
          "attendance.correct",
          "attendance.register",
        ],
        fallback: fake,
        getViewerId: () => storedViewerId() ?? DEMO.teacher,
        storage: localStorage,
      })
    : undefined;
if (server) startOfflineQueue(server.queue);
const client = server?.client ?? fake;
const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <ApiProvider client={client}>
        <QueryClientProvider client={queryClient}>
          <Toaster>
            <RouterProvider router={router} />
          </Toaster>
        </QueryClientProvider>
      </ApiProvider>
    </I18nextProvider>
  </StrictMode>,
);

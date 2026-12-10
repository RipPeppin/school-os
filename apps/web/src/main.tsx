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
          "assignments.todo",
          "assignments.toGrade",
          "assignments.list",
          "assignments.get",
          "assignments.save",
          "assignments.submit",
          "assignments.queue",
          "assignments.grade",
          "assignments.setPosted",
          "attendance.forStudent",
          "attendance.sectionToday",
          "attendance.take",
          "attendance.absencesToday",
          "attendance.correct",
          "attendance.register",
          "gradebook.studentGrades",
          "gradebook.section",
          "gradebook.setResult",
          "gradebook.trend",
          "gradebook.glance",
          "announcements.list",
          "announcements.reach",
          "announcements.create",
          "announcements.update",
          "announcements.delete",
          "calendar.events",
          "calendar.sections",
          "calendar.createPersonal",
          "calendar.feed",
          "calendar.feedLink",
          "calendar.resetFeed",
          "calendar.feedSettings",
          "calendar.setFeedSettings",
          "messaging.threads",
          "messaging.recipients",
          "messaging.start",
          "messaging.send",
          "messaging.update",
          "messaging.oversee",
        ],
        fallback: fake,
        getViewerId: () => storedViewerId() ?? DEMO.teacher,
        storage: localStorage,
      })
    : undefined;
if (server) startOfflineQueue(server.queue);
const client = server?.client ?? fake;
// The server's file storage; fake data keeps none (ApiProvider's default).
const files =
  import.meta.env.VITE_API === "server"
    ? {
        upload: async (file: File) => {
          const body = new FormData();
          body.set("file", file);
          const res = await fetch("/files", { method: "POST", body, credentials: "include" });
          const json: unknown = await res.json();
          const key = json && typeof json === "object" ? Reflect.get(json, "key") : undefined;
          if (!res.ok || typeof key !== "string") throw new Error(`Upload failed (${res.status})`);
          return { key };
        },
        url: (key: string) => `/files/${encodeURIComponent(key)}`,
      }
    : undefined;
const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000 } } });

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root).render(
  <StrictMode>
    <I18nextProvider i18n={i18n}>
      <ApiProvider client={client} files={files}>
        <QueryClientProvider client={queryClient}>
          <Toaster>
            <RouterProvider router={router} />
          </Toaster>
        </QueryClientProvider>
      </ApiProvider>
    </I18nextProvider>
  </StrictMode>,
);

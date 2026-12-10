import "@school-os/ui/globals.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { ApiProvider } from "@school-os/contract/react";
import { Toaster } from "@school-os/ui/components/toast";
import { storedViewerId } from "./core/hooks.ts";
import i18n from "./lib/i18n.ts";
import { router } from "./router.tsx";

// shortcut: every build answers from generated fake data; switch to an HTTP client (oRPC RPCLink/OpenAPILink) once a server exists (#6).
// Loaded as its own chunk so the generator never weighs down the app code.
const { createFakeClient } = await import("@school-os/fake-data");
// Development only: ?languages=en opens the fake school as English-only (docs/development.md).
const englishOnly = new URLSearchParams(location.search).get("languages") === "en";
const client = createFakeClient({ getViewerId: storedViewerId, englishOnly });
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

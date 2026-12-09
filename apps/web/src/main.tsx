import "@school-os/ui/globals.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { ApiProvider } from "@school-os/contract/react";
import { router } from "./router.tsx";

// shortcut: every build answers from generated fake data; switch to an HTTP client (oRPC RPCLink/OpenAPILink) once a server exists (#6).
// Loaded as its own chunk so the generator never weighs down the app code.
const { createFakeClient } = await import("@school-os/fake-data");
const client = createFakeClient();
const queryClient = new QueryClient();

const root = document.getElementById("root");
if (!root) throw new Error("index.html is missing #root");

createRoot(root).render(
  <StrictMode>
    <ApiProvider client={client}>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </ApiProvider>
  </StrictMode>,
);

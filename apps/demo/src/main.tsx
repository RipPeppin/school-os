// The demo's one page, twice: the outer one shows the demo bar and runs the server's worker, and
// the one in its frame is the school-os app. In a frame the app keeps a whole window of its own, so
// its layout needs no changes for the bar above it.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { watchLargeText } from "@school-os/ui/lib/large-text";
import { Demo } from "./demo.tsx";
import { openApp } from "./frame.ts";
import { FRAME_PARAM, startHost } from "./host.ts";

const url = new URL(location.href);
const host = parent === globalThis.window ? undefined : parent.schoolOsDemo;
// Not only with the mark: the app also reloads its own page, without it.
if (host) {
  // The mark is ours; the app never sees it.
  url.searchParams.delete(FRAME_PARAM);
  history.replaceState(history.state, "", url);
  void openApp(host);
} else {
  const root = document.getElementById("root");
  if (!root) throw new Error("index.html is missing #root");
  watchLargeText();
  createRoot(root).render(
    <StrictMode>
      <Demo host={startHost()} />
    </StrictMode>,
  );
}

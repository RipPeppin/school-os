// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { SidebarProvider, useSidebar } from "./sidebar.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const State = () => <output>{useSidebar().state}</output>;

// The old listener matched event.key "b", which an Arabic layout never types (issue 472).
it("toggles with Ctrl+B on an Arabic keyboard layout", async () => {
  // No i18next instance here, so t() answers with the key it was asked for.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <SidebarProvider>
        <State />
      </SidebarProvider>,
    ),
  );
  const press = () =>
    act(async () => {
      document.body.dispatchEvent(
        // The B key on an Arabic layout types "لا".
        new KeyboardEvent("keydown", { key: "لا", code: "KeyB", ctrlKey: true, bubbles: true }),
      );
    });
  expect(container.textContent).toBe("expanded");
  await press();
  expect(container.textContent).toBe("collapsed");
  await press();
  expect(container.textContent).toBe("expanded");
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

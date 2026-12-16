// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { Sidebar, SidebarProvider, useSidebar } from "./sidebar.tsx";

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

// On a phone the menu is a modal sheet, which pauses page shortcuts; Ctrl+B must still close it.
it("closes the phone menu with Ctrl+B", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query) =>
      ({
        matches: true,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
      }) as unknown as MediaQueryList,
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const Open = () => <output>{String(useSidebar().openMobile)}</output>;
  await act(async () =>
    root.render(
      <SidebarProvider>
        <Open />
        <Sidebar>
          <a href="/home">Home</a>
        </Sidebar>
      </SidebarProvider>,
    ),
  );
  const press = () =>
    act(async () => {
      (document.activeElement ?? document.body).dispatchEvent(
        new KeyboardEvent("keydown", { key: "b", code: "KeyB", ctrlKey: true, bubbles: true }),
      );
    });
  const open = () => container.querySelector("output")?.textContent;
  expect(open()).toBe("false");
  await press();
  expect(open()).toBe("true");
  await press();
  expect(open()).toBe("false");
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

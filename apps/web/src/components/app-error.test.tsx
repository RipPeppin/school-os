// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "../lib/i18n.ts";
import {
  AppError,
  isChunkLoadError,
  NotFound,
  RootErrorBoundary,
  ScreenError,
} from "./app-error.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let container: HTMLElement;
let root: Root;
let crash = true;

beforeEach(() => {
  crash = true;
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  // React logs every caught render error; the tests cause them on purpose.
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  await i18n.changeLanguage("en");
});

/** The app's shell in miniature: a sidebar link that must keep working, and the app's fallbacks. */
async function renderAt(path: string, thrown: unknown = new Error("bug")) {
  const rootRoute = createRootRoute({
    component: () => (
      <>
        <nav>
          <Link to="/">Sidebar home</Link>
        </nav>
        <Outlet />
      </>
    ),
  });
  const home = createRoute({
    getParentRoute: () => rootRoute,
    path: "/",
    component: () => <p>Home screen</p>,
  });
  const broken = createRoute({
    getParentRoute: () => rootRoute,
    path: "/broken",
    component: function Broken() {
      if (crash) throw thrown;
      return <p>Fixed screen</p>;
    },
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([home, broken]),
    history: createMemoryHistory({ initialEntries: [path] }),
    defaultErrorComponent: ScreenError,
    defaultNotFoundComponent: NotFound,
  });
  await act(async () => {
    root.render(
      <I18nextProvider i18n={i18n}>
        <RouterProvider router={router} />
      </I18nextProvider>,
    );
  });
}

const click = (name: string) =>
  act(async () => {
    const el = [...container.querySelectorAll<HTMLElement>("a, button")].find(
      (e) => e.textContent === name,
    );
    if (!el) throw new Error(`No "${name}" in: ${container.textContent}`);
    el.click();
  });

describe("a screen that crashes", () => {
  it("shows a recoverable error inside the shell, and the sidebar still works", async () => {
    await renderAt("/broken");
    expect(container.textContent).toContain("This screen hit a problem");
    expect(container.textContent).toContain("Sidebar home");

    crash = false;
    await click("Try again");
    expect(container.textContent).toContain("Fixed screen");
  });

  it("lets the sidebar leave the broken screen", async () => {
    await renderAt("/broken");
    await click("Sidebar home");
    expect(container.textContent).toContain("Home screen");
  });

  it("speaks Arabic", async () => {
    await i18n.changeLanguage("ar");
    await renderAt("/broken");
    expect(container.textContent).toContain("حدثت مشكلة في هذه الشاشة");
  });

  it("offers a reload when a code file failed to load after a deploy", async () => {
    await renderAt(
      "/broken",
      new TypeError("Failed to fetch dynamically imported module: /assets/x.js"),
    );
    expect(container.textContent).toContain("school-os has been updated");
    expect(container.textContent).toContain("Reload");
    expect(container.textContent).toContain("Sidebar home");
  });
});

describe("an unknown address", () => {
  it("shows a 404 inside the shell in English", async () => {
    await renderAt("/no/such/page");
    expect(container.textContent).toContain("Page not found");
    expect(container.textContent).toContain("Sidebar home");
  });

  it("shows a 404 in Arabic", async () => {
    await i18n.changeLanguage("ar");
    await renderAt("/no/such/page");
    expect(container.textContent).toContain("الصفحة غير موجودة");
  });
});

describe("the root error boundary", () => {
  function Boom(): never {
    throw new Error("provider failed");
  }

  it("catches a boot or provider error with a reload action instead of a blank screen", async () => {
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <RootErrorBoundary>
            <Boom />
          </RootErrorBoundary>
        </I18nextProvider>,
      );
    });
    expect(container.textContent).toContain("school-os didn't load");
    expect(container.querySelector("button")?.textContent).toBe("Try again");
  });

  it("offers a reload in Arabic when a code file failed to load", async () => {
    await i18n.changeLanguage("ar");
    await act(async () => {
      root.render(
        <I18nextProvider i18n={i18n}>
          <AppError error={new TypeError("Importing a module script failed.")} onRetry={() => {}} />
        </I18nextProvider>,
      );
    });
    expect(container.textContent).toContain("تم تحديث school-os");
    expect(container.textContent).toContain("إعادة التحميل");
  });
});

describe("isChunkLoadError", () => {
  it("knows each browser's message for a missing code file", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: x"))).toBe(
      true,
    );
    expect(isChunkLoadError(new TypeError("error loading dynamically imported module: x"))).toBe(
      true,
    );
    expect(isChunkLoadError(new TypeError("Importing a module script failed."))).toBe(true);
    expect(isChunkLoadError(new Error("Unable to preload CSS for /assets/x.css"))).toBe(true);
    expect(isChunkLoadError(new Error("bug"))).toBe(false);
    expect(isChunkLoadError("dynamically imported module")).toBe(false);
  });
});

// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { QueryError } from "./query-error.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

it("says what failed and retries on request", async () => {
  // No i18next instance here, so t() answers with the key it was asked for.
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const container = document.createElement("div");
  const root = createRoot(container);
  const onRetry = vi.fn();
  await act(async () => root.render(<QueryError kind="network" onRetry={onRetry} />));
  expect(container.querySelector('[role="alert"]')?.textContent).toBe("errors.network");
  const button = container.querySelector("button");
  await act(async () => button?.click());
  expect(onRetry).toHaveBeenCalledOnce();
  await act(async () => root.unmount());
  vi.restoreAllMocks();
});

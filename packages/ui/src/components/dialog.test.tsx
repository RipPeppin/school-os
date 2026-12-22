// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createInstance } from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { expect, it } from "vitest";
import { Dialog, DialogContent } from "./dialog.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

// The close button's hidden name was fixed English, so Arabic screen readers heard "Close" (issue 603).
it("names the close button in Arabic", async () => {
  const i18n = createInstance();
  await i18n
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: { common: { close: "إغلاق" } } } } });
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Dialog open>
          <DialogContent aria-label="x" />
        </Dialog>
      </I18nextProvider>,
    ),
  );
  const names = [...document.querySelectorAll("button")].map((b) => b.textContent);
  expect(names).toContain("إغلاق");
  await act(async () => root.unmount());
  container.remove();
});

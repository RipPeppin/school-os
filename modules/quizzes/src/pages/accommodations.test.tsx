// @vitest-environment happy-dom
import { PersonId, SectionId } from "@school-os/contract";
import { createInstance } from "i18next";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { expect, it, vi } from "vitest";
import { ReadOnlyAccommodations } from "./accommodations.tsx";

vi.mock("../hooks.ts", () => ({
  useClassRoster: () => ({ data: [] }),
  useClassDeparted: () => ({ data: [{ id: "p-1", givenName: "Safiya", familyName: "Ali" }] }),
}));

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

it("names a student who left and still has an accommodation", async () => {
  const i18n = createInstance();
  await i18n.use(initReactI18next).init({ lng: "en", resources: {} });
  const container = document.createElement("div");
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <ReadOnlyAccommodations
          sectionId={SectionId.parse("sec")}
          accommodations={[
            { studentId: PersonId.parse("p-1"), extraMinutes: 5, extraAttempts: 0, dueAt: null },
          ]}
        />
      </I18nextProvider>,
    ),
  );
  expect(container.textContent).toContain("Safiya");
  expect(container.textContent).not.toContain("p-1");
  await act(async () => root.unmount());
});

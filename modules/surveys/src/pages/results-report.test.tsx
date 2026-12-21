// @vitest-environment happy-dom
import { DEFAULT_PRINT_SETTINGS, type RunSurvey } from "@school-os/contract";
import { createInstance } from "i18next";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { beforeAll, expect, it } from "vitest";
import { ResultsReport } from "./results-report.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

// No translations: t() returns the key.
const i18n = createInstance();
beforeAll(() => i18n.use(initReactI18next).init({ lng: "en", resources: {} }));

const survey: RunSurvey = {
  id: "s1",
  title: "Lunch",
  audience: { kind: "staff" },
  questions: [
    { kind: "choice", text: "Which day?", options: ["Monday", "Friday"] },
    { kind: "long", text: "Anything else?" },
    { kind: "agree", text: "Lunch is long enough" },
  ],
  named: false,
  closesOn: "2026-12-01",
  closed: true,
  invited: 20,
  answered: 8,
  minGroup: 5,
};

it("prints counts and percentages, never a written answer or a hidden question", async () => {
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <ResultsReport
          schoolName="Test School"
          settings={DEFAULT_PRINT_SETTINGS}
          survey={survey}
          answered={8}
          results={[
            { kind: "counts", answered: 8, counts: [6, 2] },
            { kind: "texts", answered: 7, texts: ["My name is Sam and I hate fish"] },
            { kind: "hidden" },
          ]}
        />
      </I18nextProvider>,
    ),
  );
  const report = document.body.querySelector("[data-print-report]");
  const text = report?.textContent ?? "";
  expect(text).toContain("Test School");
  // The title, like everything else, sits where only a print the Print button prepared shows it.
  expect(report?.querySelector("[data-print-content] h1")?.textContent).toBe(survey.title);
  expect(
    report?.querySelector(":scope > :not([data-print-content], [data-print-unverified], style)"),
  ).toBeNull();
  expect(text).not.toContain("print.confidential");
  expect(text).toContain("Monday");
  expect(text).toContain("surveys.printWritten");
  expect(text).not.toContain("Sam");
  expect(report?.querySelectorAll("table")).toHaveLength(1);
  expect(text).toContain("surveys.hidden");
  await act(async () => root.unmount());
  expect(document.body.querySelector("[data-print-report]")).toBeNull();
});

it("prints a named survey's counts as personal data, with no written answer", async () => {
  const root = createRoot(document.createElement("div"));
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <ResultsReport
          schoolName="Test School"
          settings={DEFAULT_PRINT_SETTINGS}
          survey={{ ...survey, named: true }}
          answered={1}
          results={[
            { kind: "counts", answered: 1, counts: [1, 0] },
            { kind: "texts", answered: 1, texts: ["I hate fish"] },
            { kind: "hidden" },
          ]}
        />
      </I18nextProvider>,
    ),
  );
  const text = document.body.querySelector("[data-print-report]")?.textContent ?? "";
  expect(text).toContain("print.confidential");
  expect(text).toContain("surveys.printNamed");
  expect(text).toContain("surveys.nobody");
  expect(text).not.toContain("fish");
  await act(async () => root.unmount());
});

it("prints no results while the school's print settings load or after they fail", async () => {
  for (const settings of ["loading", "failed"] as const) {
    const root = createRoot(document.createElement("div"));
    await act(async () =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <ResultsReport
            schoolName="Test School"
            settings={settings}
            survey={survey}
            answered={8}
            results={[{ kind: "counts", answered: 8, counts: [6, 2] }]}
          />
        </I18nextProvider>,
      ),
    );
    const text = document.body.querySelector("[data-print-report]")?.textContent ?? "";
    expect(text).toContain(
      settings === "loading" ? "print.settingsLoading" : "print.settingsFailed",
    );
    expect(text).not.toContain("Monday");
    await act(async () => root.unmount());
  }
});

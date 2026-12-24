import { expect, it } from "vitest";
import { buildRecap } from "./recap.ts";

it("counts highlights but sends only the newest title per kind, in both languages", () => {
  const note = {
    date: "2026-12-23",
    kind: "new" as const,
    prs: [1, 2],
    en: { title: "New tools", detail: "Read more" },
    ar: { title: "أدوات جديدة", detail: "اقرأ المزيد" },
  };
  const older = { ...note, date: "2026-12-22", prs: [3] };
  const { items, total } = buildRecap([note, older, { ...older, kind: "fixed", prs: [4] }]);
  expect(total).toBe(3);
  expect(items).toEqual([
    { date: note.date, kind: "new", en: note.en.title, ar: note.ar.title },
    { date: older.date, kind: "fixed", en: note.en.title, ar: note.ar.title },
  ]);
  expect(buildRecap([note]).revision).not.toBe(buildRecap([{ ...note, prs: [1, 2, 3] }]).revision);
  expect(buildRecap([]).items).toEqual([]);
});

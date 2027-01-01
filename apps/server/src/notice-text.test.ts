import { PersonId } from "@school-os/contract";
import { expect, it } from "vitest";
import { noticeText } from "./notice-text.ts";

const meeting = (n: number, who = n) => ({
  student: { id: PersonId.parse(`student-${who}`), givenName: `Name${who}`, familyName: "Aziz" },
  startsAt: `2026-12-1${n}T14:20:00`,
  lastDay: "2026-12-09",
});

it("names one student leaving as one, however many meetings they had", () => {
  const one = noticeText.conferencesByLeaving([meeting(0), meeting(1, 0)], false);
  expect(one.body).toContain("This student is leaving the school.");
  const two = noticeText.conferencesByLeaving([meeting(0), meeting(1)], false);
  expect(two.body).toContain("These students are leaving the school.");
});

it("keeps a long list of meetings off the lock screen, and in the notice", () => {
  const few = noticeText.conferencesByLeaving(
    [0, 1, 2].map((n) => meeting(n)),
    false,
  );
  expect(few).not.toHaveProperty("outside");
  const many = noticeText.conferencesByLeaving(
    [0, 1, 2, 3].map((n) => meeting(n)),
    false,
  );
  expect(many.body).toContain("Name3 Aziz");
  expect(many).toMatchObject({
    outside: { title: many.title, body: "Open Conferences in school-os to see which." },
    translations: { ar: { outside: { title: many.translations.ar.title } } },
  });
});

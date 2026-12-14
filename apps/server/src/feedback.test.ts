import { describe, expect, it, vi } from "vitest";
import { personalDataCutter, tellHost } from "./feedback.ts";
import type { EmailSender } from "./notifications.ts";

describe("tellHost", () => {
  it("emails the host the school's ID, never the note", async () => {
    const email = vi.fn<EmailSender>(async () => {});
    await tellHost(email, "host@example.org", "oak");
    expect(email).toHaveBeenCalledWith({
      to: "host@example.org",
      subject: "New feedback for school-os (oak)",
      text: "Someone at oak sent feedback. Read it with: school-os feedback",
    });
  });

  it("sends nothing without HOST_EMAIL or email set up", async () => {
    const email = vi.fn<EmailSender>(async () => {});
    await tellHost(email, undefined, "oak");
    await tellHost(undefined, "host@example.org", "oak");
    expect(email).not.toHaveBeenCalled();
  });

  it("throws a failed email, so the feedback.notify job retries it", async () => {
    await expect(
      tellHost(async () => Promise.reject(new Error("smtp down")), "host@example.org", "oak"),
    ).rejects.toThrow("smtp down");
  });
});

describe("personalDataCutter", () => {
  const person = { givenName: "Maryam", familyName: "Al-Rashidi", email: null };
  const cut = personalDataCutter([
    { ...person, id: "student-1", arabicName: "مريم الرشيدي", arabicGivenName: "مريم" },
    { ...person, id: "student-2", arabicName: "أحمد فاطمة", arabicGivenName: null },
  ]);

  it.each([
    ["درجات مريم لا تظهر", "درجات [removed] لا تظهر"],
    ["والواجب لمريم مفقود، أنا ومريم", "والواجب [removed] مفقود، أنا [removed]"],
    ["ولمريم وبالرشيدي وللرشيدي", "[removed] [removed] [removed]"],
    ["مَرْيَم ومـريم", "[removed] [removed]"],
    ["احمد وفاطمه", "[removed] [removed]"],
    ["اتصل على ٠١٢٣ ٤٥٦ ٧٨٩", "اتصل على [removed]"],
    ["Maryam's row, STUDENT-1, a@b.org", "[removed]'s row, [removed], [removed]"],
  ])("cuts %s", (text, expected) => {
    expect(cut(text)).toBe(expected);
  });

  it("keeps ordinary words", () => {
    const text = "الصفحة لا تعمل بعد الحفظ. The page is blank on row 12.";
    expect(cut(text)).toBe(text);
  });
});

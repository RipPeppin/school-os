// Who may post, change and remove announcements, and what readers learn about the sender.
import { describe, expect, it } from "vitest";
import { DEMO, createFakeClient, generateDataset } from "./index.ts";

const db = generateDataset();
const mine = db.sections.find(
  (s) => s.teacherIds.includes(DEMO.teacher) && s.studentIds.includes(DEMO.student612),
)!;
const notMine = db.sections.find((s) => !s.teacherIds.includes(DEMO.teacher))!;

/** One shared school, with a View as switch. */
function school() {
  let viewerId: string = DEMO.teacher;
  const api = createFakeClient({ getViewerId: () => viewerId });
  return { api, as: (id: string) => (viewerId = id) };
}
const post = { title: "Bring a calculator", body: "We start the unit on Monday." };

describe("announcements", () => {
  it("lets a teacher post to their own class, and families in it see who sent it", async () => {
    const { api, as } = school();
    const audience = { scope: "section" as const, sectionId: mine.id };
    expect((await api.announcements.reach({ audience })).families).toBeGreaterThan(0);
    const card = await api.announcements.create({ ...post, audience });
    expect(card).toMatchObject({ courseName: mine.courseName, postedAs: undefined });
    as(DEMO.parent);
    const seen = (await api.announcements.list({})).find((a) => a.id === card.id);
    expect(seen?.author.familyName).toBeTruthy();
  });

  it("keeps a teacher to their own classes, and urgent to the office", async () => {
    const { api } = school();
    const forbidden = { code: "FORBIDDEN" };
    await expect(
      api.announcements.create({ ...post, audience: { scope: "section", sectionId: notMine.id } }),
    ).rejects.toMatchObject(forbidden);
    await expect(
      api.announcements.create({ ...post, audience: { scope: "school" } }),
    ).rejects.toMatchObject(forbidden);
    await expect(
      api.announcements.create({
        ...post,
        urgent: true,
        audience: { scope: "section", sectionId: mine.id },
      }),
    ).rejects.toMatchObject(forbidden);
  });

  it("shows a school notice from the office by role", async () => {
    const { api, as } = school();
    as(DEMO.office);
    const card = await api.announcements.create({
      ...post,
      audience: { scope: "grade", gradeLevel: 7 },
    });
    expect(card.postedAs).toBe("office");
    as(DEMO.billing);
    await expect(
      api.announcements.create({ ...post, audience: { scope: "school" } }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("lets only the author edit, and the author or principal delete", async () => {
    const { api, as } = school();
    const card = await api.announcements.create({
      ...post,
      audience: { scope: "section", sectionId: mine.id },
    });
    const edited = await api.announcements.update({ id: card.id, ...post, title: "Calculators" });
    expect(edited).toMatchObject({ title: "Calculators", editedAt: expect.any(String) });
    as(DEMO.office);
    await expect(api.announcements.delete({ id: card.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    as(DEMO.principal);
    await api.announcements.delete({ id: card.id });
    expect((await api.announcements.list({})).some((a) => a.id === card.id)).toBe(false);
  });
});

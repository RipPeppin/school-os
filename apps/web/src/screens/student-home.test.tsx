// @vitest-environment happy-dom-server
import { PersonId } from "@school-os/contract";
import { expect, it } from "vitest";
import { DEMO, describeServer, fakeSchool, findText, renderApp } from "../testing/app.tsx";

describeServer("student Home", () => {
  // Issue 964: however busy the day is, the call-off is said first.
  it("says a meeting is off today however many earlier events the day has", async () => {
    const school = fakeSchool(DEMO.principal);
    const { client } = school;
    for (const hour of ["06", "07", "08", "09"])
      await client.calendar.saveSchoolEvent({
        title: `Assembly ${hour}`,
        kind: "event",
        startsAt: `2026-12-09T${hour}:00:00`,
        endsAt: `2026-12-09T${hour}:30:00`,
        allDay: false,
        audience: { scope: "school" },
      });
    const { id } = await client.groups.save({
      name: "Archery",
      kindId: "activity",
      ownerId: PersonId.parse(DEMO.teacher),
      studentIds: [PersonId.parse(DEMO.studentHigh)],
      staffIds: [],
      schedule: { days: [3], startsAt: 930, endsAt: 990 },
    });
    await client.groups.callOff({ id, changeId: "call-off-archery", date: "2026-12-09" });
    school.viewAs(DEMO.studentHigh);
    await renderApp("/", school);
    expect(await findText("Archery is off today")).toBeTruthy();
  });

  // Issue 770: an empty list and a failed one must not look the same.
  it("says nothing waits only once it knows", async () => {
    const school = fakeSchool(DEMO.studentHigh);
    school.network.broken = "home/student";
    await renderApp("/", school);
    expect(await findText("The school system had a problem. Try again in a moment.")).toBeTruthy();
    expect(document.body.textContent).not.toContain("Nothing is waiting for you.");
    expect(document.body.textContent).not.toContain("Nothing in the next week.");
  });
});

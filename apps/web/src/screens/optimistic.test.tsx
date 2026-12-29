// @vitest-environment happy-dom-server
// Attendance, scores and replies show at once; a refused save puts the screen back and says so
// (issue 452).
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { act } from "react";
import { createApiUtils } from "@school-os/contract/react";
import { expect, it } from "vitest";
import {
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  findField,
  findGroup,
  findText,
  queryText,
  renderApp,
  type,
  waitFor,
} from "../testing/app.tsx";

/** Holds every answer from the server until the returned function is called. */
function hold(school: ReturnType<typeof fakeSchool>) {
  let open = () => {};
  school.network.held = new Promise<void>((resolve) => (open = resolve));
  return () => {
    school.network.held = undefined;
    open();
  };
}

describeServer("changes that show before the server answers", () => {
  it("says the register is waiting to be sent at once, and keeps the marks when the server refuses", async () => {
    const school = fakeSchool(DEMO.teacher);
    school.queue.setOwner(DEMO.teacher);
    // The fake school leaves the last class's register untaken.
    const section = (await school.client.core.sections({})).at(-1)!;
    const register = await school.client.attendance.sectionToday({ sectionId: section.id });
    const student = register.entries[0]!.student;
    const name = `${student.givenName} ${student.familyName}`;
    const other = register.entries[1]!.student;
    const otherName = `${other.givenName} ${other.familyName}`;
    await renderApp(`/classes/${section.id}/attendance`, school);
    await click(await findButton(`Absent, ${name}`, await findGroup(`${name} Present`)));

    school.network.refuse = "attendance/take";
    await click(await findButton("Save: 1 not present"));
    await findText("Attendance wasn't saved. Please try again.");
    expect(queryText("Already taken today")).toBe(false);
    // The mark is back as unsaved, so saving again needs no retyping.
    const absent = await findButton(`Absent, ${name}`, await findGroup(`${name} Absent`));
    expect(absent.getAttribute("aria-pressed")).toBe("true");

    school.network.refuse = undefined;
    const release = hold(school);
    await click(await findButton("Save: 1 not present"));
    await findText("Changes are waiting to be sent to the school.");
    expect(queryText("Already taken today")).toBe(false);
    expect(queryText("Attendance saved")).toBe(false);
    // A mark and a second Save while the first is sending: saved once the first ends, never
    // "saved on this device" to a teacher who is online, and never lost.
    await click(await findButton(`Absent, ${otherName}`, await findGroup(`${otherName} Present`)));
    await click(await findButton("Save: 2 not present"));
    release();
    const statusOf = async (id: string) =>
      (await school.client.attendance.sectionToday({ sectionId: section.id })).entries.find(
        (e) => e.student.id === id,
      )?.status;
    for (let tries = 0; (await statusOf(other.id)) !== "absent"; tries++) {
      if (tries > 100) throw new Error("The mark saved during a save was lost.");
      await act(() => new Promise((r) => setTimeout(r, 20)));
    }
    expect(await statusOf(student.id)).toBe("absent");
    expect(queryText("Attendance saved")).toBe(true);
    expect(queryText("Saved on this device")).toBe(false);
  });

  it("puts a refused score back, and sends it again from the message", async () => {
    const school = fakeSchool(DEMO.teacher);
    const section = (await school.client.core.sections({}))[0]!;
    const book = await school.client.gradebook.section({ sectionId: section.id });
    // A title no other work shares, so the cell's label finds this one.
    const item = book.lineItems.find(
      (i) => book.lineItems.filter((other) => other.title === i.title).length === 1,
    )!;
    const student = book.students[0]!;
    const scoreOf = async () =>
      (await school.client.gradebook.section({ sectionId: section.id })).results.find(
        (r) => r.lineItemId === item.id && r.studentId === student.id,
      )?.score;
    const before = await scoreOf();
    const score = before === 1 ? "2" : "1";
    await renderApp(`/classes/${section.id}/grades`, school);
    const cell = await findField(`${student.givenName} ${student.familyName}, ${item.title}`);
    const shown = cell.value;

    school.network.refuse = "gradebook/setResult";
    await type(cell, score);
    await act(async () => cell.dispatchEvent(new FocusEvent("focusout", { bubbles: true })));
    await findText("That score wasn't saved. Please try again.");
    await waitFor(() => cell.value === shown, "the saved score to come back");
    expect(await scoreOf()).toBe(before);

    school.network.refuse = undefined;
    await click(await findButton("Try again"));
    expect(cell.value).toBe(score);
    for (let tries = 0; (await scoreOf()) !== Number(score); tries++) {
      if (tries > 100) throw new Error("The score sent again was never saved.");
      await act(() => new Promise((r) => setTimeout(r, 20)));
    }
  });

  it("clears the reply box at once, waits offline, and sends when the connection returns", async () => {
    const school = fakeSchool(DEMO.teacher);
    school.queue.setOwner(DEMO.teacher);
    const thread = (await school.client.messaging.threads())[0]!;
    await renderApp(`/inbox?c=${thread.id}`, school);
    const box = await findField("Reply");

    school.network.offline = true;
    await type(box, "Running late today");
    await click(await findButton("Send"));
    expect(box.value).toBe("");
    // happy-dom is always online, so the waiting reply says it is sending.
    await findText("Sending…");
    expect(queryText("Running late today")).toBe(true);

    school.network.offline = false;
    await act(() => school.queue.flush());
    await waitFor(() => !queryText("Sending…"), "the reply to be sent");
    // Never gone in between: the server's copy shows before the waiting one leaves.
    expect(queryText("Running late today")).toBe(true);
    const saved = (await school.client.messaging.threads()).find((t) => t.id === thread.id);
    expect(saved?.messages.at(-1)?.body).toBe("Running late today");

    // Refused: the reply goes back in the box to send again.
    school.network.refuse = "messaging/send";
    await type(box, "This one is refused");
    await click(await findButton("Send"));
    await findText("Couldn't send. Your reply is still here; try again.");
    await waitFor(() => box.value === "This one is refused", "the reply back in the box");
  });

  it("lets go of a Staff Hub conversation's earlier pages once every reaction is answered (issue 896)", async () => {
    const school = fakeSchool(DEMO.principal);
    const hub = school.client.staffHub;
    const { topics } = await hub.inbox({ filter: "recent" });
    const topicId = topics[0]!.id;
    // Not the newest one: its reaction is also in the topic, so each reload would bring a new page.
    const messageId = (await hub.history({ topicId })).messages.at(-2)!.id;
    // A colleague's reaction keeps the button on screen when the teacher takes theirs back.
    await hub.act({ messageId, action: { kind: "react", emoji: "🎉", active: true } });

    school.viewAs(DEMO.teacher);
    const { queryClient } = await renderApp(`/staff-hub?topic=${topicId}`, school);
    // A finished change keeps its page for the library's gcTime, which is not what this counts.
    queryClient.setDefaultOptions({ mutations: { gcTime: 0 } });
    const queryKey = createApiUtils(school.client).staffHub.history.key();
    const page = () =>
      queryClient.getQueriesData<object>({ queryKey }).flatMap(([, data]) => data ?? [])[0]!;
    const reaction = await findButton("🎉 · 1 reaction");

    const pages = [new WeakRef(page())];
    // Eight changes still leave more pages than the five allowed if the old chain stays alive.
    // The colleague's reaction keeps this button mounted through every toggle.
    for (let turn = 0; turn < 8; turn++) {
      await click(reaction);
      const label = turn % 2 === 0 ? "🎉 · 2 reactions" : "🎉 · 1 reaction";
      await waitFor(
        () =>
          reaction.getAttribute("aria-label") === label &&
          !queryClient.isMutating() &&
          !queryClient.isFetching({ queryKey }),
        `the settled reaction ${label}`,
      );
      expect(page()).not.toBe(pages.at(-1)?.deref());
      pages.push(new WeakRef(page()));
    }
    setFlagsFromString("--expose-gc");
    const collectGarbage: unknown = runInNewContext("gc");
    await act(() => new Promise((r) => setTimeout(r, 50)));
    if (typeof collectGarbage === "function") collectGarbage();
    const kept = pages.filter((ref) => ref.deref()).length;
    // The one on screen, and the few React and the last change still hold.
    expect(kept).toBeLessThanOrEqual(5);
  });
});

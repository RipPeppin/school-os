// @vitest-environment happy-dom-server
import { createApiUtils } from "@school-os/contract/react";
import { act } from "react";
import { expect, it } from "vitest";
import {
  click,
  DEMO,
  describeServer,
  fakeSchool,
  findButton,
  renderApp,
  waitFor,
} from "../testing/app.tsx";

describeServer("preloading a screen on intent (issue 444)", () => {
  it("starts the register when its link is focused, and opening it fetches it no second time", async () => {
    const school = fakeSchool(DEMO.teacher);
    const { queryClient } = await renderApp("/", school);
    const link = await findButton("Take attendance");
    const sectionId = /\/classes\/([^/]+)\/attendance/.exec(link.getAttribute("href") ?? "")?.[1];
    expect(sectionId).toBeDefined();
    const key = createApiUtils(school.client).attendance.sectionToday.queryKey({
      input: { sectionId: sectionId ?? "" },
    });
    expect(queryClient.getQueryState(key)).toBeUndefined();

    await act(async () => link.focus());
    await waitFor(() => queryClient.getQueryState(key)?.status === "success", "the register");

    await click(link);
    await findButton(/^Save/);
    expect(queryClient.getQueryState(key)?.dataUpdateCount).toBe(1);
  });
});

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
  findText,
  renderApp,
  waitFor,
} from "../testing/app.tsx";

describeServer("preloading a screen on intent (issue 444)", () => {
  it("starts a tab's data when its link is focused, and opening it fetches it no second time", async () => {
    const school = fakeSchool(DEMO.teacher);
    const section = (await school.client.core.sections({})).at(0);
    const sectionId = section?.id ?? "";
    // The class overview doesn't load the assignments list, so only the preload can start it.
    const { queryClient } = await renderApp(`/classes/${sectionId}`, school);
    // The app's freshness window (main.tsx), so a preload counts as fresh when the tab opens.
    queryClient.setDefaultOptions({
      queries: { ...queryClient.getDefaultOptions().queries, staleTime: 30_000 },
    });
    const key = createApiUtils(school.client).assignments.list.queryKey({ input: { sectionId } });
    const link = await findButton("Assignments");
    expect(queryClient.getQueryState(key)).toBeUndefined();

    await act(async () => link.focus());
    await waitFor(() => queryClient.getQueryState(key)?.status === "success", "the assignments");

    await click(link);
    await findText("New assignment");
    expect(queryClient.getQueryState(key)?.dataUpdateCount).toBe(1);
  });
});

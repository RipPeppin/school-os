// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { Command, CommandInput, CommandItem, CommandList } from "./command.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

// UI SDK's own fuzzy match found nothing for these (issue 477).
it.each([
  ["with harakat", "التَّقويم", "التقويم"],
  ["with a plain alef for hamza", "الاعلانات", "الإعلانات"],
  ["with hamza for a plain alef", "الأسرة", "الاسرة"],
  ["with madda", "آخر", "اخر الأخبار"],
  ["with tatweel and alef wasla", "ٱلتـقويم", "التقويم"],
])("finds an Arabic command typed %s", async (_, query, label) => {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () =>
    root.render(
      <Command>
        <CommandInput placeholder="Search" />
        <CommandList>
          {[label, "الحضور"].map((l) => (
            <CommandItem key={l} value={l} label={l}>
              {l}
            </CommandItem>
          ))}
        </CommandList>
      </Command>,
    ),
  );
  const input = container.querySelector("input");
  if (!input) throw new Error("no search field");
  await act(async () => {
    Reflect.set(HTMLInputElement.prototype, "value", query, input);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const shown = [...container.querySelectorAll("[role=option]:not([hidden])")].map(
    (o) => o.textContent,
  );
  expect(shown).toEqual([label]);
  await act(async () => root.unmount());
  container.remove();
});

// Renders the whole app at a path, as one fake person, wired the way main.tsx wires it, so a test
// drives the screens as a user would: real routes, shell, English text and fake school data.
// The helpers below find things by what a person sees (text, labels, button names), not by markup.
import { type ApiClient } from "@school-os/contract";
import { ApiProvider } from "@school-os/contract/react";
import { createFakeClient, DEMO } from "@school-os/fake-data";
import { Toaster } from "@school-os/ui/components/toast";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { I18nextProvider } from "react-i18next";
import { afterEach } from "vitest";
import i18n from "../lib/i18n.ts";
import { router as appRouter } from "../router.tsx";

export { DEMO };

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  document.body.replaceChildren();
  localStorage.clear();
  await i18n.changeLanguage("en");
});

/** One fake school whose viewer can change, so a test can set things up as one person and look as another. */
export function fakeSchool(viewerId: string = DEMO.teacher) {
  let viewer = viewerId;
  const client = createFakeClient({ getViewerId: () => viewer });
  return { client, viewAs: (id: string) => (viewer = id) };
}

export async function renderApp(
  path: string,
  school: { client: ApiClient } | string = DEMO.teacher,
) {
  const { client } = typeof school === "string" ? fakeSchool(school) : school;
  // No retries: a refused call shows its error at once instead of waiting out the backoff.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createRouter({
    ...appRouter.options,
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  const r = root;
  await act(async () =>
    r.render(
      <I18nextProvider i18n={i18n}>
        <ApiProvider client={client}>
          <QueryClientProvider client={queryClient}>
            <Toaster>
              <RouterProvider router={router} />
            </Toaster>
          </QueryClientProvider>
        </ApiProvider>
      </I18nextProvider>,
    ),
  );
  return { router, client };
}

/** Retries `find` while the screen loads and settles, until it returns something. */
export async function waitFor<T>(find: () => T | null | undefined | false, what: string) {
  const until = Date.now() + 4000;
  for (;;) {
    const found = find();
    if (found) return found;
    if (Date.now() > until)
      throw new Error(`Timed out waiting for ${what}. Page: ${document.body.textContent}`);
    await act(() => new Promise((r) => setTimeout(r, 10)));
  }
}

const squash = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const accessibleName = (el: Element) =>
  squash(
    el.getAttribute("aria-label") ??
      (el.getAttribute("aria-labelledby") &&
        document.getElementById(el.getAttribute("aria-labelledby") ?? "")?.textContent) ??
      el.textContent,
  );
const matches = (text: string, want: string | RegExp) =>
  typeof want === "string" ? text === want : want.test(text);
const all = <E extends Element = HTMLElement>(selector: string, within: ParentNode = document) => [
  ...within.querySelectorAll<E>(selector),
];

/** Buttons, links and menu items with this name, in page order. */
export const buttons = (name: string | RegExp, within?: ParentNode) =>
  all("button, a, [role=menuitemradio], [role=menuitem], [role=option]", within).filter((el) =>
    matches(accessibleName(el), name),
  );

export const findButton = (name: string | RegExp, within?: ParentNode) =>
  waitFor(() => buttons(name, within)[0], `a button named ${name}`);

/** The innermost element whose text contains `text`. */
export const findText = (text: string | RegExp, within: ParentNode = document) =>
  waitFor(
    () =>
      all(within === document ? "body *" : "*", within)
        .filter((el) =>
          typeof text === "string"
            ? el.textContent?.includes(text)
            : text.test(el.textContent ?? ""),
        )
        .at(-1),
    `text ${text}`,
  );

export const queryText = (text: string) => document.body.textContent?.includes(text) ?? false;

/** The text field a label (or aria-label) names. */
export const findField = (label: string | RegExp) =>
  waitFor(() => {
    const control = labelled(label);
    if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement)
      return control;
    return all<HTMLInputElement | HTMLTextAreaElement>("input, textarea").find((el) =>
      matches(squash(el.getAttribute("aria-label")), label),
    );
  }, `a field labelled ${label}`);

const labelled = (label: string | RegExp) => {
  const byLabel = all<HTMLLabelElement>("label").find((l) => matches(squash(l.textContent), label));
  return byLabel ? document.getElementById(byLabel.htmlFor) : null;
};

/** Opens the drop-down a label names and picks the option with this name. */
export async function choose(label: string | RegExp, option: string) {
  const trigger = await waitFor(() => labelled(label), `a drop-down labelled ${label}`);
  await act(async () => {
    trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "mouse" }));
    trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    trigger.click();
  });
  await click(
    await waitFor(
      () => all("[role=option]").find((o) => squash(o.textContent) === option),
      `option ${option}`,
    ),
  );
}

/** A group (toggle group, radio group, list) by its accessible name. */
export const findGroup = (name: string | RegExp) =>
  waitFor(
    () =>
      all("[role=group], [role=radiogroup], nav, form").find((el) =>
        matches(accessibleName(el), name),
      ),
    `a group named ${name}`,
  );

export const click = (el: HTMLElement) => act(async () => el.click());

/** Types a whole value the way React sees it: through the element's own value setter. */
export const type = (el: HTMLInputElement | HTMLTextAreaElement, value: string) =>
  act(async () => {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement : HTMLInputElement;
    Reflect.set(proto.prototype, "value", value, el);
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });

/** Chooses a file in a file input, as the file picker would. */
export const chooseFile = (input: HTMLInputElement, file: File) =>
  act(async () => {
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });

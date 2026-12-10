// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AttachmentsField, type AttachmentItem } from "./work-attachments.tsx";

Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

const labels = {
  addFile: "Add file",
  uploading: "Uploading",
  uploadFailed: "Upload failed",
  link: "Link",
  addLink: "Add link",
  badLink: "Bad link",
  remove: (name: string) => `Remove ${name}`,
};

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

/** Picks files in the hidden file input, as the browser's file dialog would. */
async function pick(...files: File[]) {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("no file input");
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => {
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
}

describe("AttachmentsField", () => {
  it("keeps the files that uploaded when another fails, and says so", async () => {
    const onChange = vi.fn<(value: AttachmentItem[]) => void>();
    const upload = vi.fn(async (file: File) => {
      if (file.name === "bad.pdf") throw new Error("too big");
      return { key: `key-${file.name}` };
    });
    await act(async () =>
      root.render(
        <AttachmentsField
          value={[{ kind: "link", url: "https://example.org/a" }]}
          onChange={onChange}
          upload={upload}
          hrefFor={() => undefined}
          labels={labels}
        />,
      ),
    );
    await pick(
      new File(["a"], "good.pdf", { type: "application/pdf" }),
      new File(["b"], "bad.pdf"),
    );
    expect(onChange).toHaveBeenCalledWith([
      { kind: "link", url: "https://example.org/a" },
      { kind: "file", name: "good.pdf", type: "application/pdf", key: "key-good.pdf" },
    ]);
    expect(container.textContent).toContain("Upload failed");
  });

  it("tells the form while files are uploading, so it can hold its submit", async () => {
    let finish = () => {};
    const upload = () =>
      new Promise<{ key: string }>((resolve) => {
        finish = () => resolve({ key: "k" });
      });
    const onUploadingChange = vi.fn<(uploading: boolean) => void>();
    await act(async () =>
      root.render(
        <AttachmentsField
          value={[]}
          onChange={() => {}}
          upload={upload}
          hrefFor={() => undefined}
          onUploadingChange={onUploadingChange}
          labels={labels}
        />,
      ),
    );
    await pick(new File(["a"], "a.txt"));
    expect(onUploadingChange.mock.calls).toEqual([[true]]);
    await act(async () => finish());
    expect(onUploadingChange.mock.calls).toEqual([[true], [false]]);
  });
});

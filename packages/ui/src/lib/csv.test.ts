import { afterEach, describe, expect, it, vi } from "vitest";
import { downloadCsv, toCsv } from "./csv.ts";

describe("toCsv", () => {
  it("quotes cells, doubles quotes and joins rows with CRLF", () => {
    expect(
      toCsv([
        ["a", 'say "hi"'],
        [1, null],
      ]),
    ).toBe('"a","say ""hi"""\r\n"1",""');
  });

  it("stops a spreadsheet running a cell as a formula", () => {
    expect(toCsv([["=SUM(A1)", "+1", "-x", "@cmd", "\tx", "\rx"]])).toBe(
      `"'=SUM(A1)","'+1","'-x","'@cmd","'\tx","'\rx"`,
    );
  });

  it("leaves numbers alone, negative ones too", () => {
    expect(toCsv([[-3, 4.5]])).toBe('"-3","4.5"');
  });
});

describe("downloadCsv", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("starts the file with a UTF-8 byte-order mark, so Excel reads Arabic", async () => {
    let saved: Blob | undefined;
    const link = { href: "", download: "", click: vi.fn<() => void>() };
    vi.stubGlobal("document", { createElement: () => link });
    vi.stubGlobal("URL", {
      createObjectURL: (blob: Blob) => ((saved = blob), "blob:x"),
      revokeObjectURL: vi.fn<() => void>(),
    });
    downloadCsv("a.csv", '"عربي"');
    const bytes = new Uint8Array(await (saved ?? new Blob()).arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder().decode(bytes)).toBe('"عربي"');
    expect([link.download, link.click.mock.calls.length]).toEqual(["a.csv", 1]);
  });
});

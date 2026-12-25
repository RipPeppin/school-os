// The shell's strings live in <lang>/shell.ts and each area's in <lang>/<area>.ts; en.ts and ar.ts
// only join them (ADR 0011, issue 176).
import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { ar } from "./ar.ts";
import { shell as arShell } from "./ar/shell.ts";
import { en } from "./en.ts";
import { shell as enShell } from "./en/shell.ts";

// The app shell's own areas. A module's strings get a new file, not a key here.
const SHELL = [
  "common",
  "nav",
  "navHint",
  "roles",
  "noAccess",
  "theme",
  "language",
  "palette",
  "shortcuts",
  "help",
  "signIn",
  "appError",
  "screenError",
  "queryError",
  "print",
  "toast",
  "newVersion",
  "notFound",
  "account",
  "errors",
  "offline",
  "feedback",
];

const areas = (lang: string) =>
  readdirSync(`${import.meta.dirname}/${lang}`)
    .map((f) => f.replace(/\.ts$/, ""))
    .filter((f) => f !== "shell");

describe("translation layout", () => {
  it("keeps module strings out of the shell file", () => {
    expect(Object.keys(enShell)).toEqual(SHELL);
    expect(Object.keys(arShell)).toEqual(SHELL);
  });

  it("joins one file per area and defines nothing in the barrels", () => {
    expect(areas("ar")).toEqual(areas("en"));
    expect(Object.keys(en).sort()).toEqual([...SHELL, ...areas("en")].sort());
    expect(Object.keys(ar).sort()).toEqual([...SHELL, ...areas("ar")].sort());
  });
});

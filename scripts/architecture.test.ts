// The seams lint can't see whole (issue 318, ADR 0002, ADR 0005, ADR 0009). Lint skips the shadcn
// components and can't resolve a relative path to the package it lands in, so this reads every
// import in modules/ and packages/ui/ and checks where it goes.
import { globSync, readFileSync } from "node:fs";
import { posix, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "..");

/** Every import, re-export and dynamic import in a file's source. */
const specifiers = (source: string) =>
  [...source.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'`]([^"'`]+)["'`]/g)].flatMap((m) =>
    m[1] ? [m[1]] : [],
  );

/** Where a file sits: inside a module, inside packages/ui, or elsewhere. */
const placeOf = (file: string) => {
  const module = /^modules\/([^/]+)\//.exec(file)?.[1];
  if (module) return { kind: "module", folder: `modules/${module}/` } as const;
  if (file.startsWith("packages/ui/")) return { kind: "ui", folder: "packages/ui/" } as const;
  return { kind: "other" } as const;
};

/** Only this file of a module calls the API (ADR 0002). */
const isHooks = (file: string) => /^modules\/[^/]+\/src\/hooks\.ts$/.test(file);
const API_ACCESS = /^(@tanstack\/react-query|@school-os\/contract\/react)$/;

/**
 * The broken rules in one file, given its path from the repository root with forward slashes. The
 * last test calls it on made-up files too, to prove each rule bites.
 */
const violations = (file: string, source: string): string[] => {
  const place = placeOf(file);
  if (place.kind === "other") return [];
  return specifiers(source).flatMap((spec) => {
    const broken = (rule: string) => [`${file}: "${spec}" ${rule}`];
    if (spec.startsWith(".")) {
      const target = posix.join(posix.dirname(file), spec);
      return target.startsWith(place.folder)
        ? []
        : broken(`leaves ${place.folder}: import the other package through its exports`);
    }
    if (/^@school-os\/[^/]+\/src(\/|$)/.test(spec))
      return broken("reaches into another package's files: import it through its exports");
    if (place.kind === "module") {
      if (spec.startsWith("@orpc/"))
        return broken("is oRPC: modules call the API through hooks.ts");
      if (API_ACCESS.test(spec) && !isHooks(file))
        return broken(
          "calls the API outside hooks.ts: pages get data only from the module's hooks",
        );
      return [];
    }
    if (/^@school-os\/(module-[^/]+|web|fake-data)(\/|$)/.test(spec))
      return broken("is a module, the web app or fake data: packages/ui depends on none of them");
    return [];
  });
};

const sources = () =>
  globSync(["modules/*/src/**/*.{ts,tsx}", "packages/ui/src/**/*.{ts,tsx}"], { cwd: root }).map(
    (f) => relative(root, resolve(root, f)).replaceAll("\\", "/"),
  );

describe("architecture seams", () => {
  it("finds the files it checks", () => {
    const files = sources();
    expect(files.some((f) => f.startsWith("modules/"))).toBe(true);
    expect(files.some((f) => f.startsWith("packages/ui/src/components/"))).toBe(true);
  });

  it("modules and packages/ui keep to their seams", () => {
    const broken = sources().flatMap((f) => violations(f, readFileSync(resolve(root, f), "utf8")));
    expect(broken).toEqual([]);
  });

  it("each rule refuses a made-up violation", () => {
    const page = "modules/gradebook/src/pages/grades.tsx";
    const ui = "packages/ui/src/components/button.tsx";
    const cases: [string, string][] = [
      [page, `import { x } from "../../../home/src/hooks.ts";`],
      [page, `import { x } from "@school-os/module-home/src/hooks.ts";`],
      [page, `import { os } from "@orpc/client";`],
      [page, `import { useQuery } from "@tanstack/react-query";`],
      [page, `const { useApi } = await import("@school-os/contract/react");`],
      [page, "const { useApi } = await import(`@school-os/contract/react`);"],
      ["modules/gradebook/src/manifest.ts", `export { useApi } from "@school-os/contract/react";`],
      [ui, `import { Grades } from "@school-os/module-gradebook";`],
      [ui, `import { app } from "@school-os/web";`],
      [ui, `import { DEMO } from "@school-os/fake-data";`],
      [ui, `import { menu } from "../../../../apps/web/src/menu.ts";`],
      [ui, `import "../../../../modules/home/src/index.ts";`],
    ];
    expect(cases.filter(([file, source]) => violations(file, source).length !== 1)).toEqual([]);
    // What stays allowed: the module's own files, another module's exports, and hooks.ts.
    expect(violations(page, `import { useGrades } from "../hooks.ts";`)).toEqual([]);
    expect(violations(page, `import { TodoList } from "@school-os/module-home";`)).toEqual([]);
    expect(
      violations(
        "modules/gradebook/src/hooks.ts",
        `import { useApi } from "@school-os/contract/react";`,
      ),
    ).toEqual([]);
    expect(violations(ui, `import { cn } from "../../lib/utils.ts";`)).toEqual([]);
  });
});

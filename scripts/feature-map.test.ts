// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { mapVisits, nothingBelowHeader } from "./feature-map.ts";

const root = resolve(import.meta.dirname, "..");

describe("verify:screen --all", () => {
  it("opens a row as each person it names, with its $ parts filled in", () => {
    const row = (route: string, allowed: string, blocked: string) =>
      `| \`${route}\` | Screen | ${allowed} | ${blocked} | Check |`;
    const map = [
      row("/projects", "`staff-principal`", "`guardian-demo-1`, `student-demo-10`"),
      row("/calendar", "everyone", "None"),
      row("/classes/$sectionId/assignments/$assignmentId/questions", "`staff-math`", "None"),
    ].join("\n");
    const paths = mapVisits(map).map((v) => `${v.path} ${v.person}`);
    expect(paths).toEqual(
      expect.arrayContaining([
        "/projects staff-principal",
        "/projects guardian-demo-1",
        "/projects student-demo-10",
        "/calendar student-demo-10",
        "/classes/section-49/assignments/section-49-quiz-1/questions staff-math",
      ]),
    );
    expect(paths.filter((p) => p.startsWith("/calendar "))).toHaveLength(4);
  });

  it("opens every row of the real map as someone, with no $ part left", () => {
    const markdown = readFileSync(resolve(root, "docs/agents/feature-map.md"), "utf8");
    for (const [line = ""] of markdown.matchAll(/^\| `\/.*$/gm)) {
      // mapVisits("") is only the empty cases.
      expect(mapVisits(line).length, `no one to open this row as: ${line}`).toBeGreaterThan(
        mapVisits("").length,
      );
    }
    expect(mapVisits(markdown).filter((v) => v.path.includes("$"))).toEqual([]);
  });
});

describe("nothingBelowHeader", () => {
  const main = (html: string) => {
    const el = document.createElement("main");
    el.innerHTML = html;
    return el;
  };
  const frame = `<nav>Classes › Geometry</nav><header><h1>Geometry</h1><p>Grade 10</p></header>
    <nav><a href="#">Assignments</a></nav>`;

  it("finds a page with only its header and a back link empty (#417)", () => {
    expect(
      nothingBelowHeader(main(`${frame}<div><a href="#">Back to the assignment</a></div>`)),
    ).toBe(true);
  });

  it("counts a message, a list of links or a control as content", () => {
    expect(nothingBelowHeader(main(`${frame}<a href="#">Back</a><p>No rubric yet.</p>`))).toBe(
      false,
    );
    expect(nothingBelowHeader(main(`${frame}<ul><li><a href="#">Geometry</a></li></ul>`))).toBe(
      false,
    );
    expect(nothingBelowHeader(main(`${frame}<button>New rubric</button>`))).toBe(false);
  });
});

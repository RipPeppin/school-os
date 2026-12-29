import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { check, checkAll, isDocsOnly, record, type Repo } from "./cold-review.ts";

const X = "a".repeat(40);
const Y = "b".repeat(40);

function fake(over: Partial<Repo> = {}) {
  const calls: string[] = [];
  const repo: Repo = {
    changedPaths: () => ["apps/server/src/access.ts"],
    status: () => ({ state: "", byPerson: false }),
    openHeads: () => [X, Y],
    pullRequest: () => ({ head: X, base: "main", state: "open" }),
    comment: (pr, body) => {
      calls.push(`comment ${pr} ${body}`);
      return "https://example.test/note";
    },
    setStatus: (sha, state) => calls.push(`${state} ${sha}`),
    ...over,
  };
  return { repo, calls };
}

describe("isDocsOnly", () => {
  it.each([
    [["docs/privacy.md", "README.md", "docs/images/a.svg", "docs/adr/0001-x.md"], true],
    // A code file moved into docs/: git lists the old name too.
    [["apps/server/src/access.ts", "docs/access.md"], false],
    [["docs/run.ts"], false],
    [["docs/diagrams/page.html"], false],
    [["docs/.claude/skills/a/SKILL.md"], false],
    [["docs/AGENTS.md"], false],
    [["AGENTS.md"], false],
    [["docs/images/screenshots/parent-grades.webp"], false],
    [["GLOSSARY.md"], false],
    [["GEMINI.md"], false],
    [["CLAUDE.local.md"], false],
    [["AGENTS.override.md"], false],
    [["Docs/privacy.md"], false],
    [["docs/privacy.md\n.github/workflows/ci.yml"], false],
    [["docs/a.md/evil.ts"], false],
    [[".github/workflows/cold-review.yml"], false],
    [["pnpm-lock.yaml"], false],
    [["apps/help/src/content/docs/groups.md"], false],
    [["scripts/cold-review/cold-review.ts", "docs/privacy.md"], false],
    [[], false],
  ])("%j is %s", (paths, docs) => expect(isDocsOnly(paths)).toBe(docs));

  it("one code file among thousands of docs counts", () => {
    const docs = Array.from({ length: 4000 }, (_, i) => `docs/research/${i}.md`);
    expect(isDocsOnly(docs)).toBe(true);
    expect(isDocsOnly([...docs, "apps/a.ts"])).toBe(false);
  });

  it("knows every doc that code reads", () => {
    const root = resolve(import.meta.dirname, "../..");
    const files = execFileSync("git", ["ls-files", "*.ts", "*.tsx", "*.mjs", "*.astro"], {
      cwd: root,
      encoding: "utf8",
    });
    const read = files
      .split("\n")
      .filter((file) => file !== "" && !file.startsWith("prototypes/"))
      .flatMap((file) => [
        ...readFileSync(resolve(root, file), "utf8").matchAll(
          /(?:readFileSync\(|^import )[^\n]*?["'/](docs\/[\w/.-]+\.\w+)/gm,
        ),
      ])
      .flatMap((match) => (match[1] ? [match[1]] : []));
    expect(read.length).toBeGreaterThan(0);
    expect(read.filter((path) => isDocsOnly([path]))).toEqual([]);
  });
});

describe("check", () => {
  it("is green for docs and pending for code", () => {
    const docs = fake({ changedPaths: () => ["docs/privacy.md"] });
    check(docs.repo, X);
    expect(docs.calls).toEqual([`success ${X}`]);
    const code = fake();
    check(code.repo, X);
    expect(code.calls).toEqual([`pending ${X}`]);
  });

  it("is pending when git can't tell what changed", () => {
    const { repo, calls } = fake({
      changedPaths: () => {
        throw new Error("no merge base");
      },
    });
    check(repo, X);
    expect(calls).toEqual([`pending ${X}`]);
  });

  it("keeps a verdict a person recorded", () => {
    const { repo, calls } = fake({
      status: () => ({ state: "failure", byPerson: true }),
      changedPaths: () => ["docs/a.md"],
    });
    check(repo, X);
    expect(calls).toEqual([]);
  });

  it("writes only when the status changes", () => {
    const same = fake({ status: () => ({ state: "pending", byPerson: false }) });
    check(same.repo, X);
    expect(same.calls).toEqual([]);
    const other = fake({ status: () => ({ state: "success", byPerson: false }) });
    check(other.repo, X);
    expect(other.calls).toEqual([`pending ${X}`]);
  });

  it("checks every open pull request, also after one that fails", () => {
    const { repo, calls } = fake({
      status: (sha) => {
        if (sha === X) throw new Error("GitHub is down");
        return { state: "", byPerson: false };
      },
    });
    expect(checkAll(repo)).toBe(false);
    expect(calls).toEqual([`pending ${Y}`]);
    expect(checkAll(fake().repo)).toBe(true);
  });
});

describe("record", () => {
  it("writes the note, then turns the reviewed commit green", () => {
    const { repo, calls } = fake();
    record(repo, 7, X, "PASS", "Ran the tests.");
    expect(calls).toEqual([
      `comment 7 Ran the tests.\n\n**Cold review: PASS** for commit ${X}\n`,
      `success ${X}`,
    ]);
  });

  it("turns a FIX red", () => {
    const { repo, calls } = fake();
    record(repo, 7, X, "FIX", "access.ts:3 lets a parent in.");
    expect(calls.at(-1)).toBe(`failure ${X}`);
  });

  it.each([
    [
      "a commit that is no longer the head",
      { head: Y, base: "main", state: "open" },
      "notes",
      "Review that commit",
    ],
    [
      "a pull request into another branch",
      { head: X, base: "feat/a", state: "open" },
      "notes",
      "Point it at main",
    ],
    ["a closed pull request", { head: X, base: "main", state: "closed" }, "notes", "#7 is closed"],
    ["empty notes", { head: X, base: "main", state: "open" }, " \n", "notes are empty"],
  ])("refuses %s and writes nothing", (_, pullRequest, notes, message) => {
    const { repo, calls } = fake({ pullRequest: () => pullRequest });
    expect(() => record(repo, 7, X, "PASS", notes)).toThrow(message);
    expect(calls).toEqual([]);
  });
});

// The real command on a real history, with a `gh` that prints the status instead of setting it.
describe("the workflow's command", () => {
  let dir = "";
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.test", ...args], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const write = (path: string, text: string) => {
    writeFileSync(join(dir, path), text);
    git("add", "-A");
  };
  const commit = () => {
    git("commit", "-q", "-m", "test");
    return git("rev-parse", "HEAD");
  };
  const status = (sha: string) =>
    /state=(\w+)/.exec(
      execFileSync("node", [join(import.meta.dirname, "main.ts"), "check"], {
        cwd: dir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        env: { ...process.env, OPEN_HEAD: sha, PATH: `${dir}/.git/bin:${process.env["PATH"]}` },
      }) + readFileSync(join(dir, ".git/status"), "utf8"),
    )?.[1];

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "cold-review-"));
    git("init", "-q", "-b", "main");
    git("remote", "add", "origin", dir);
    mkdirSync(join(dir, ".git/bin"));
    writeFileSync(
      join(dir, ".git/bin/gh"),
      `#!/bin/sh\ncase "$2" in */pulls[?]*) echo "$OPEN_HEAD" ;; */statuses[?]*) echo " " ;; *) echo "$@" > "${dir}/.git/status" ;; esac\n`,
      { mode: 0o755 },
    );
    mkdirSync(join(dir, "docs"));
    write("access.ts", "export const allowed = false;\n");
    write("docs/a.md", "a\n");
    commit();
  });
  afterAll(() => rmSync(dir, { recursive: true }));

  it("passes docs, and counts a file moved into docs/ under its old name", () => {
    git("update-ref", "refs/remotes/origin/main", "main");
    git("switch", "-q", "-c", "docs-only");
    write("docs/b.md", "b\n");
    expect(status(commit())).toBe("success");
    git("switch", "-q", "-c", "moved", "main");
    git("mv", "access.ts", "docs/access.md");
    expect(status(commit())).toBe("pending");
  });

  it("doesn't pass a merge that has two starting points on main and undoes one of them", () => {
    git("switch", "-q", "-c", "feature", "main");
    write("access.ts", "export const allowed = true;\n");
    const feature = commit();
    git("switch", "-q", "main");
    write("docs/c.md", "c\n");
    const before = commit();
    git("merge", "-q", "--no-ff", "-m", "test", "feature");
    git("update-ref", "refs/remotes/origin/main", "main");
    git("switch", "-q", "-c", "undo", before);
    git("merge", "-q", "-s", "ours", "-m", "test", feature);
    write("docs/d.md", "d\n");
    expect(status(commit())).toBe("pending");
  });

  it("doesn't pass a branch that holds another branch's work and undoes it", () => {
    git("switch", "-q", "-c", "other", "origin/main");
    write("access.ts", "export const allowed = 'only staff';\n");
    commit();
    git("switch", "-q", "-c", "undoes-other");
    git("revert", "--no-edit", "HEAD");
    write("docs/e.md", "e\n");
    expect(status(commit())).toBe("pending");
  });

  it("passes docs that merged a newer main", () => {
    git("switch", "-q", "docs-only");
    git("merge", "-q", "-m", "test", "origin/main");
    expect(status(git("rev-parse", "HEAD"))).toBe("success");
  });
});

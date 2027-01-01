import { describe, expect, it } from "vitest";
import {
  attachPr,
  board,
  claim,
  heartbeat,
  readHistory,
  reap,
  release,
  sharedPaths,
  type Comment,
  type Deps,
  type GitHub,
  type Issue,
  type PullRequest,
} from "./ticket.ts";

const HOUR = 60 * 60 * 1000;

/** An in-memory GitHub. `beforePost` runs just before a comment lands, to slip in another thread's claim. */
function fakeGitHub(start: Date) {
  let clock = start.getTime();
  let nextId = 1;
  const comments = new Map<number, Comment[]>();
  const claimed = new Set<number>();
  const ready: Issue[] = [];
  const prs: PullRequest[] = [];
  const siblings: Issue[] = [];
  const hooks: { beforePost?: (issue: number) => void } = {};
  const post = (issue: number, body: string): Comment => {
    const comment = { id: nextId++, body, createdAt: new Date(clock).toISOString() };
    comments.set(issue, [...(comments.get(issue) ?? []), comment]);
    return comment;
  };
  const github: GitHub = {
    comments: (issue) => comments.get(issue) ?? [],
    addComment: (issue, body) => {
      const hook = hooks.beforePost;
      delete hooks.beforePost;
      hook?.(issue);
      return post(issue, body);
    },
    deleteComment: (id) => {
      for (const [issue, list] of comments)
        comments.set(
          issue,
          list.filter((c) => c.id !== id),
        );
    },
    setClaimed: (issue, on) => {
      if (on) claimed.add(issue);
      else claimed.delete(issue);
    },
    issues: (label) =>
      label === "agent:claimed"
        ? [...claimed].map((number) => ({ number, title: "", assignees: 1, openBlockers: 0 }))
        : ready.map((i) => ({ ...i, assignees: claimed.has(i.number) ? 1 : i.assignees })),
    openPullRequests: () => prs,
    siblings: () => siblings,
  };
  return {
    github,
    comments,
    claimed,
    ready,
    prs,
    siblings,
    hooks,
    advance: (ms: number) => void (clock += ms),
    now: () => new Date(clock),
    deps: (agent: string): Deps => ({
      github,
      agent,
      branch: `feat/${agent}`,
      now: () => new Date(clock),
    }),
  };
}

describe("pnpm ticket", () => {
  it("lets exactly one of two racing claims win, and the loser leaves no comment", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    // Thread B read the issue as free too, but its claim lands just before A's.
    gh.hooks.beforePost = () => {
      expect(claim(gh.deps("b"), 7, ["modules/grades"], "none found").kind).toBe("claimed");
    };
    const a = claim(gh.deps("a"), 7, ["modules/grades"], "none found");
    expect(a).toMatchObject({ kind: "race_lost", winner: { agent: "b" } });
    expect(gh.comments.get(7)).toHaveLength(1);
    expect(board(gh.deps("a")).live.map((l) => l.agent)).toEqual(["b"]);
  });

  it("refuses a live claim and a ticket with an open PR", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    claim(gh.deps("a"), 7, ["docs"], "none found");
    expect(claim(gh.deps("b"), 7, ["docs"], "none found")).toMatchObject({
      kind: "refused",
      reason: "already_claimed",
    });
    gh.prs.push({ number: 50, url: "u50", title: "", body: "Closes #8", files: [] });
    expect(claim(gh.deps("b"), 8, ["docs"], "none found")).toMatchObject({
      kind: "refused",
      reason: "open_pr",
    });
  });

  it("expires a lease after four hours unless renewed, and reaps it", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    claim(gh.deps("a"), 7, ["docs"], "none found");
    gh.advance(3 * HOUR);
    heartbeat(gh.deps("a"), 7);
    gh.advance(3 * HOUR);
    expect(reap(gh.deps("z"))).toEqual([]);
    gh.advance(2 * HOUR);
    expect(board(gh.deps("z")).expired.map((l) => l.issue)).toEqual([7]);
    expect(reap(gh.deps("z"))).toEqual([7]);
    expect(gh.claimed.has(7)).toBe(false);
    expect(board(gh.deps("z")).expired).toEqual([]);
    expect(claim(gh.deps("b"), 7, ["docs"], "none found").kind).toBe("claimed");
  });

  it("keeps a lease with an open PR alive past its expiry", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    claim(gh.deps("a"), 7, ["docs"], "none found");
    attachPr(gh.deps("a"), 7, "u51");
    gh.prs.push({ number: 51, url: "u51", title: "", body: "Closes #7", files: [] });
    gh.advance(10 * HOUR);
    expect(reap(gh.deps("z"))).toEqual([]);
    expect(board(gh.deps("z")).live[0]?.pr).toBe("u51");
    gh.prs.length = 0; // the PR closed without merging
    expect(reap(gh.deps("z"))).toEqual([7]);
  });

  it("only lets the owner release, and frees the ticket", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    gh.ready.push({ number: 7, title: "Seven", assignees: 0, openBlockers: 0 });
    claim(gh.deps("a"), 7, ["docs"], "none found");
    expect(board(gh.deps("a")).frontier).toEqual([]);
    expect(() => release(gh.deps("b"), 7, "mine now")).toThrow(/claimed by a/);
    release(gh.deps("a"), 7, "done");
    expect(board(gh.deps("a")).frontier.map((i) => i.number)).toEqual([7]);
  });

  it("claims and releases for a contributor who may not label or assign", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    gh.ready.push({ number: 7, title: "Seven", assignees: 0, openBlockers: 0 });
    gh.github.setClaimed = () => {
      throw new Error("HTTP 403: Must have admin rights to Repository.");
    };
    expect(claim(gh.deps("fork"), 7, ["docs"], "none found").kind).toBe("claimed");
    expect(claim(gh.deps("b"), 7, ["docs"], "none found").kind).toBe("refused");
    release(gh.deps("fork"), 7, "done");
    expect(claim(gh.deps("b"), 7, ["docs"], "none found").kind).toBe("claimed");
  });

  it("selects the frontier: unassigned, unblocked, unclaimed, no open PR", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    gh.ready.push(
      { number: 1, title: "free", assignees: 0, openBlockers: 0 },
      { number: 2, title: "blocked", assignees: 0, openBlockers: 1 },
      { number: 3, title: "assigned", assignees: 1, openBlockers: 0 },
      { number: 4, title: "has PR", assignees: 0, openBlockers: 0 },
      { number: 5, title: "claimed", assignees: 0, openBlockers: 0 },
    );
    gh.prs.push({ number: 50, url: "u50", title: "", body: "fixes #4", files: [] });
    claim(gh.deps("a"), 5, ["docs"], "none found");
    expect(board(gh.deps("a")).frontier.map((i) => i.number)).toEqual([1]);
  });

  it("warns when a claim's scope overlaps another claim or an open PR", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    gh.prs.push({
      number: 50,
      url: "u50",
      title: "",
      body: "Closes #9",
      files: ["apps/server/drizzle/0012_x.sql", "README.md"],
    });
    claim(gh.deps("a"), 7, ["modules/grades/"], "none found");
    const result = claim(
      gh.deps("b"),
      8,
      ["modules\\grades\\src\\a.ts", "apps/server/drizzle"],
      "none found",
    );
    expect(result).toMatchObject({
      kind: "claimed",
      warnings: [
        { b: "claim #7", paths: ["modules/grades/src/a.ts"] },
        { b: "PR #50", paths: ["apps/server/drizzle/0012_x.sql"] },
      ],
    });
    expect(board(gh.deps("a")).overlaps).toHaveLength(2);
  });

  it("names work in progress under the same parent, even in other files", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    gh.siblings.push(
      { number: 1, title: "has a PR", assignees: 0, openBlockers: 0 },
      { number: 2, title: "claimed", assignees: 0, openBlockers: 0 },
      { number: 3, title: "not started", assignees: 0, openBlockers: 0 },
    );
    gh.prs.push({ number: 50, url: "u50", title: "", body: "Closes #1", files: ["docs/a.md"] });
    claim(gh.deps("a"), 2, ["modules/roster"], "none found");
    expect(claim(gh.deps("b"), 4, ["modules/admin"], "none found")).toMatchObject({
      warnings: [],
      related: [
        { issue: 1, where: "u50" },
        { issue: 2, where: "feat/a" },
      ],
    });
  });

  it("claims nothing until the same-job question is answered, and says first when it is taken", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    gh.siblings.push({ number: 1, title: "has a PR", assignees: 0, openBlockers: 0 });
    gh.prs.push({ number: 50, url: "u50", title: "", body: "Closes #1", files: [] });
    for (const answer of [undefined, "  "])
      expect(claim(gh.deps("a"), 7, ["docs"], answer)).toMatchObject({
        reason: "same_job_unanswered",
        related: [{ issue: 1, where: "u50" }],
      });
    expect(gh.github.comments(7)).toEqual([]);
    expect(gh.claimed.size).toBe(0);
    claim(gh.deps("a"), 7, ["docs"], "none found");
    expect(claim(gh.deps("b"), 7, ["docs"], undefined)).toMatchObject({
      reason: "already_claimed",
    });
  });

  it("records which job the claim is on the ticket", () => {
    const gh = fakeGitHub(new Date("2026-12-10T10:00:00Z"));
    claim(gh.deps("a"), 7, ["docs"], "give several students a last day. Uses leaving.ts");
    expect(gh.comments.get(7)?.[0]?.body).toContain(
      "**Same job?** give several students a last day. Uses leaving.ts",
    );
  });

  it("counts merged pull requests and fixes, and skips direct commits", () => {
    const log = [
      "Merge pull request #12 from a/b\tfix: close a class\n\0",
      "Merge pull request #11 from a/c\tfeat: fix up the office page\n\nMore.\0",
      "docs: pushed straight to main\t\0",
    ].join("\n");
    expect(readHistory(log)).toEqual({
      merged: 2,
      fixes: 1,
      newest: ["#12 fix: close a class", "#11 feat: fix up the office page"],
    });
    expect(readHistory("")).toEqual({ merged: 0, fixes: 0, newest: [] });
  });

  it("matches paths by folder, not by prefix text", () => {
    expect(sharedPaths(["modules/grade"], ["modules/grades/a.ts"])).toEqual([]);
    expect(sharedPaths(["."], ["docs/a.md"])).toEqual(["docs/a.md"]);
    expect(sharedPaths(["./.github/"], [".github/workflows/ci.yml"])).toEqual([
      ".github/workflows/ci.yml",
    ]);
  });
});

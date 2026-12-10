// Files this branch changes against origin/main: committed, staged, unstaged and untracked, minus deletions.
// Shared by `pnpm check:fast` and the commit guard.
import { execFileSync } from "node:child_process";

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const lines = (text: string) => text.split("\n").filter((line) => line.trim() !== "");

export function changedFiles(): string[] {
  let base = "HEAD";
  try {
    base = git("merge-base", "origin/main", "HEAD").trim();
  } catch {
    // No origin/main (a fresh clone without fetch): fall back to uncommitted changes only.
  }
  const tracked = lines(git("diff", "--name-only", "--diff-filter=d", base));
  const untracked = lines(git("ls-files", "--others", "--exclude-standard"));
  return [...new Set([...tracked, ...untracked])];
}

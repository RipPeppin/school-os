// The rules behind the Claude Code commit hook (.claude/settings.json, see docs/development.md#agent-tools).

/** The `git commit` invocations in a shell command, each as its flags and arguments. */
export function gitCommits(command: string): string[][] {
  // Split on shell separators; a commit message that contains them is cut short, which only loses flags after it.
  return command
    .split(/&&|\|\||;|\||\n/)
    .map((part) => part.trim().split(/\s+/))
    .flatMap((words) => {
      const git = words.indexOf("git");
      if (git === -1) return [];
      let i = git + 1;
      // Skip global options such as `-C dir` or `-c key=value` between `git` and the subcommand.
      while (words[i]?.startsWith("-")) i += words[i] === "-C" || words[i] === "-c" ? 2 : 1;
      return words[i] === "commit" ? [words.slice(i + 1)] : [];
    });
}

/** Whether the commit's flags sign it off: `-s`, `--signoff`, or `-s` inside a short-flag group like `-sm`. */
export function signsOff(args: string[]): boolean {
  for (const arg of args) {
    if (arg === "--signoff") return true;
    if (arg === "-m" || arg === "-F" || arg.startsWith("--")) continue;
    if (/^-[a-zA-Z]+$/.test(arg)) {
      // In a group, letters after `m` or `F` are that option's value, not flags.
      const flags = arg.slice(1).split(/[mF]/)[0] ?? "";
      if (flags.includes("s")) return true;
    }
  }
  return false;
}

/** Warnings for changes that usually need a companion change in the same branch. */
export function driftWarnings(files: string[]): string[] {
  const warnings: string[] = [];
  const changed = (pattern: RegExp) => files.some((f) => pattern.test(f));
  if (changed(/^apps\/server\/src\/db\/[^/]+-schema\.ts$/) && !changed(/^apps\/server\/drizzle\//))
    warnings.push(
      "A Drizzle schema changed but apps/server/drizzle/ did not: run `pnpm --filter @school-os/server db:generate` and commit the migration (`pnpm check:db` fails without it).",
    );
  if (changed(/^apps\/web\/src\/router\.tsx$/) && !changed(/^apps\/web\/e2e\/layout\.e2e\.ts$/))
    warnings.push(
      "apps/web/src/router.tsx changed but apps/web/e2e/layout.e2e.ts did not: add a line to `screens` for each new route (docs/usability.md#layout-check).",
    );
  return warnings;
}

// Claude Code PreToolUse hook for shell commands (.claude/settings.json). Blocks `git commit` without `-s`
// (DCO) and warns about schema or route changes that lack their companion change. Silent for anything else.
import { readFileSync } from "node:fs";
import * as z from "zod";
import { changedFiles } from "../changed-files.ts";
import { driftWarnings, gitCommits, signsOff } from "./commit-guard.ts";

const HookInput = z.object({ tool_input: z.object({ command: z.string() }) });
const input = HookInput.safeParse(JSON.parse(readFileSync(0, "utf8")));
const commits = input.success ? gitCommits(input.data.tool_input.command) : [];

if (commits.length) {
  if (!commits.every(signsOff)) {
    process.stderr.write(
      'Sign off every commit (DCO, CONTRIBUTING.md): put -s right after `git commit`, for example `git commit -s -m "type: summary"`.\n',
    );
    process.exit(2);
  }
  const warnings = driftWarnings(changedFiles());
  if (warnings.length)
    process.stdout.write(
      JSON.stringify({
        hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: warnings.join("\n") },
      }),
    );
}

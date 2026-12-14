// The name of a worktree's own development database, which `pnpm dev` seeds and `pnpm worktrees prune` drops.
import { createHash } from "node:crypto";
import { resolve, sep } from "node:path";

export const devDatabase = (worktree: string) =>
  `school_os_dev_${createHash("sha256")
    .update(`${resolve(worktree)}${sep}`)
    .digest("hex")
    .slice(0, 8)}`;

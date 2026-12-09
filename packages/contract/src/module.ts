/** What every module declares about itself (ADR 0005). A contract with module authors from 1.0 on. */
export type ModuleManifest = {
  id: string;
  name: string;
  /** Roles that see this module. Nobody else loads it. */
  roles: ReadonlyArray<"student" | "teacher" | "guardian" | "admin">;
  pages: ReadonlyArray<{ path: string; title: string }>;
  permissions: readonly string[];
  events: { sends: readonly string[]; receives: readonly string[] };
};

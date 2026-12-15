import type { LucideIcon } from "lucide-react";

/** One step of `Steps.astro`. */
export interface Step {
  title: string;
  text: string;
  icon: LucideIcon;
  /** Roadmap stages only: done shows a check, now is ringed and badged. */
  state?: "done" | "now" | "next";
  /** A short label above the title, such as a deadline. */
  when?: string;
}

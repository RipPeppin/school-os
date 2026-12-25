import { FlaskConical, Globe, MessageSquareText, School, UsersRound } from "lucide-react";
import type { Step } from "@/components/ui/steps";

// Stages and who uses each come from docs/releasing.md; the roadmap has no dates on purpose.
export const stages = [
  { title: "Planning", text: "Decisions made in the open", icon: MessageSquareText, state: "done" },
  { title: "Alpha", text: "Built and tested on fake data", icon: FlaskConical, state: "now" },
  {
    title: "Pilot",
    text: "A few teachers and families at one school",
    icon: School,
    state: "next",
  },
  {
    title: "Beta",
    text: "The whole pilot school, then a few more",
    icon: UsersRound,
    state: "next",
  },
  { title: "1.0", text: "Any school", icon: Globe, state: "next" },
] as const satisfies readonly Step[];

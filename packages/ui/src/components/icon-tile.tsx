import type { LucideIcon } from "lucide-react";
import { cn } from "@school-os/ui/lib/utils";

/**
 * Contrast says how much a thing matters; hue only says status (docs/design-system.md).
 * strong: needs preparing for or acting on (tests). medium: worth noticing. quiet: routine.
 * A status tone replaces emphasis when the thing is itself a status (attention items).
 */
const tones = {
  strong: "bg-foreground text-background",
  medium: "bg-foreground/10 text-foreground",
  quiet: "bg-muted text-muted-foreground",
  destructive: "bg-destructive text-destructive-foreground",
  warning: "bg-warning text-warning-foreground",
  success: "bg-success text-success-foreground",
  info: "bg-info text-info-foreground",
} as const;

const sizes = {
  sm: "size-6 rounded-md [&_svg]:size-3.5",
  md: "size-8 rounded-lg [&_svg]:size-4",
  lg: "size-14 rounded-2xl [&_svg]:size-7",
} as const;

/** An icon on a square tile that says what kind of thing a row is. Decorative: name the thing in text beside it. */
export function IconTile({
  icon: Icon,
  tone = "quiet",
  size = "md",
  className,
}: {
  icon: LucideIcon;
  tone?: keyof typeof tones | undefined;
  size?: keyof typeof sizes | undefined;
  className?: string | undefined;
}) {
  return (
    <span
      data-slot="icon-tile"
      data-tone={tone}
      aria-hidden
      className={cn(
        "inline-flex shrink-0 items-center justify-center",
        sizes[size],
        tones[tone],
        className,
      )}
    >
      <Icon />
    </span>
  );
}

import { IconTile } from "@school-os/ui/components/icon-tile";
import { workKindIcon } from "@school-os/ui/lib/icons";

// Same values as WorkKind in the contract; packages/ui doesn't depend on it.
type Kind = keyof typeof workKindIcon;

// Tests need preparing for, so they get the most contrast; quizzes less; daily work is quiet.
export const workKindEmphasis = {
  test: "strong",
  quiz: "medium",
  homework: "quiet",
  classwork: "quiet",
} as const;

/** The kind of a piece of work as an icon tile. Decorative: show the kind's name as text next to it. */
export function WorkKindIcon({
  kind,
  size,
  className,
}: {
  kind: Kind;
  size?: "sm" | "md" | "lg" | undefined;
  className?: string | undefined;
}) {
  return (
    <IconTile
      icon={workKindIcon[kind]}
      tone={workKindEmphasis[kind]}
      className={className}
      size={size}
    />
  );
}

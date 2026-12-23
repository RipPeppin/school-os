import type * as React from "react";
import { mergeProps, renderElement, type RenderProp } from "@ui-sdk/react/primitive";
import { cva, type VariantProps } from "class-variance-authority";
import { statusIcon } from "@school-os/ui/lib/icons";
import { cn } from "@school-os/ui/lib/utils";

const badgeVariants = cva(
  "group/badge inline-flex h-5 w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-4xl border border-transparent px-2 py-0.5 text-xs font-medium whitespace-nowrap transition-all focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 has-data-[icon=inline-end]:pe-1.5 has-data-[icon=inline-start]:ps-1.5 aria-invalid:border-destructive aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 [&>svg]:pointer-events-none [&>svg]:size-3! large-text:min-h-fit large-text:max-w-full large-text:flex-wrap large-text:text-center large-text:whitespace-normal",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground [a]:hover:bg-primary/80",
        secondary: "bg-secondary text-secondary-foreground [a]:hover:bg-secondary/80",
        // school-os: solid like the other statuses, so the most serious one is never the quietest.
        destructive:
          "bg-destructive text-destructive-foreground focus-visible:ring-destructive/40 [a]:hover:bg-destructive/90",
        outline: "border-border text-foreground [a]:hover:bg-muted [a]:hover:text-muted-foreground",
        ghost: "hover:bg-muted hover:text-muted-foreground dark:hover:bg-muted/50",
        link: "text-primary underline-offset-4 hover:underline",
        // school-os: status pairs (contrast-checked in tokens.css)
        // Finished or fine: a gray tick and words, not a tag.
        done: "px-0 text-muted-foreground has-data-[icon=inline-start]:ps-0",
        warning: "bg-warning text-warning-foreground",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

/**
 * Status variants (destructive, warning, done) lead with their status icon, so colour is
 * never the only cue. Pass `icon={false}` only where the same icon already sits beside the badge.
 */
function Badge({
  className,
  variant = "default",
  render,
  icon = true,
  children,
  ...props
}: React.ComponentProps<"span"> & {
  render?: RenderProp;
  icon?: boolean;
} & VariantProps<typeof badgeVariants>) {
  const Icon =
    icon && variant && variant in statusIcon
      ? statusIcon[variant as keyof typeof statusIcon]
      : null;
  return renderElement(
    "span",
    mergeProps(
      { "data-slot": "badge", "data-variant": variant },
      {
        className: cn(badgeVariants({ variant }), className),
        children: (
          <>
            {Icon && <Icon aria-hidden data-icon="inline-start" />}
            {children}
          </>
        ),
      },
      props,
    ),
    render,
  );
}

export { Badge, badgeVariants };

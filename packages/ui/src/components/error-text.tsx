import type * as React from "react";
import { statusIcon } from "@school-os/ui/lib/icons";
import { cn } from "@school-os/ui/lib/utils";

/** An inline error message: red text with the destructive status icon, announced to screen readers. */
export function ErrorText({ className, children, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      role="alert"
      data-slot="error-text"
      className={cn("flex items-start gap-1.5 text-sm text-destructive", className)}
      {...props}
    >
      <statusIcon.destructive className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{children}</span>
    </p>
  );
}

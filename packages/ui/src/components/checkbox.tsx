"use client";

import * as React from "react";
import {
  CheckboxIndicator,
  Checkbox as CheckboxPrimitive,
  type CheckboxIndicatorState,
} from "@ui-sdk/react/checkbox";
import { cn } from "@school-os/ui/lib/utils";

type CheckboxProps = Omit<React.ComponentProps<typeof CheckboxPrimitive>, "onCheckedChange"> & {
  /** school-os: kept from Base UI so callers pass a boolean; maps to `checked="indeterminate"`. */
  indeterminate?: boolean;
  /** school-os: reports a boolean, as Base UI did. A press never leaves it indeterminate. */
  onCheckedChange?: (checked: boolean, details: Parameters<CheckboxOnChange>[1]) => void;
};
type CheckboxOnChange = NonNullable<
  React.ComponentProps<typeof CheckboxPrimitive>["onCheckedChange"]
>;

export function Checkbox({
  className,
  indeterminate,
  checked,
  onCheckedChange,
  ...props
}: CheckboxProps): React.ReactElement {
  return (
    <CheckboxPrimitive
      {...(indeterminate ? { checked: "indeterminate" } : checked !== undefined && { checked })}
      {...(onCheckedChange && {
        onCheckedChange: (next, details) => onCheckedChange(next === true, details),
      })}
      className={cn(
        "relative inline-flex size-4.5 shrink-0 items-center justify-center rounded-lg border border-input bg-background not-dark:bg-clip-padding shadow-xs/5 outline-none ring-ring transition-shadow before:pointer-events-none before:absolute before:inset-0 before:rounded-[3px] not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_1px_--theme(--color-black/4%)] focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-background aria-invalid:border-destructive/36 focus-visible:aria-invalid:border-destructive/64 focus-visible:aria-invalid:ring-destructive/48 data-disabled:cursor-not-allowed data-disabled:opacity-64 sm:size-4 dark:not-data-checked:bg-input/32 dark:aria-invalid:ring-destructive/24 dark:not-data-disabled:not-data-checked:not-aria-invalid:before:shadow-[0_-1px_--theme(--color-white/6%)] [[data-disabled],[data-checked],[aria-invalid]]:shadow-none",
        className,
      )}
      data-slot="checkbox"
      {...props}
    >
      <CheckboxIndicator
        className="absolute -inset-px flex items-center justify-center rounded-lg text-primary-foreground data-unchecked:hidden data-checked:bg-primary data-indeterminate:text-foreground"
        data-slot="checkbox-indicator"
        render={(props: React.ComponentProps<"span">, state: CheckboxIndicatorState) => (
          <span {...props}>
            {state.indeterminate ? (
              <svg
                aria-hidden="true"
                className="size-3.5 sm:size-3"
                fill="none"
                height="24"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="3"
                viewBox="0 0 24 24"
                width="24"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path d="M5.252 12h13.496" />
              </svg>
            ) : (
              <svg
                aria-hidden="true"
                className="size-3.5 sm:size-3"
                fill="none"
                height="24"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="3"
                viewBox="0 0 24 24"
                width="24"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path d="M5.252 12.7 10.2 18.63 18.748 5.37" />
              </svg>
            )}
          </span>
        )}
      />
    </CheckboxPrimitive>
  );
}

export { CheckboxPrimitive };

import * as React from "react";
import * as ToastPrimitive from "@ui-sdk/react/toast";
import { useTranslation } from "react-i18next";
import { cn } from "@school-os/ui/lib/utils";

import { Button } from "@school-os/ui/components/button";
import {
  XIcon,
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  OctagonXIcon,
  Loader2Icon,
} from "lucide-react";

// Callers use the Base UI style `toast.add({ title })`; keep it as an alias of `toast({ title })`.
const toast = Object.assign(ToastPrimitive.toast, { add: ToastPrimitive.toast });
const createToaster = ToastPrimitive.createToaster;

function ToastRegion({
  className,
  ...props
}: React.ComponentProps<typeof ToastPrimitive.ToastRegion>) {
  return (
    <ToastPrimitive.ToastRegion
      className={cn(
        "pointer-events-none fixed inset-x-4 top-auto bottom-4 z-50 m-0 mx-auto w-auto max-w-sm overflow-visible border-0 bg-transparent p-0 outline-none sm:end-4 sm:start-auto sm:mx-0 sm:w-full",
        className,
      )}
      {...props}
    />
  );
}

function Toast({ className, ...props }: React.ComponentProps<typeof ToastPrimitive.Toast>) {
  return (
    <ToastPrimitive.Toast
      className={cn(
        "group/toast pointer-events-auto absolute end-0 bottom-0 z-[calc(1000-var(--toast-index))] w-full origin-bottom rounded-2xl border bg-popover text-popover-foreground shadow-lg will-change-transform outline-none select-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
        "[--gap:0.75rem] [--height:var(--toast-front-height,var(--toast-height))] [--offset-y:calc(var(--toast-offset,0px)*-1+calc(var(--toast-index)*var(--gap)*-1)+var(--toast-swipe-y,0px))] [--peek:0.75rem] [--scale:calc(max(0,1-(var(--toast-index)*0.1)))] [--shrink:calc(1-var(--scale))]",
        "h-(--height) [transform:translateX(var(--toast-swipe-x,0px))_translateY(calc(var(--toast-swipe-y,0px)-(var(--toast-index)*var(--peek))-(var(--shrink)*var(--height))))_scale(var(--scale))] [transition:transform_500ms_cubic-bezier(0.22,1,0.36,1),opacity_500ms,height_150ms] data-swiping:transition-none",
        "after:absolute after:top-full after:start-0 after:h-[calc(var(--gap)+1px)] after:w-full after:content-['']",
        "data-expanded:h-(--toast-height) data-expanded:[transform:translateX(var(--toast-swipe-x,0px))_translateY(var(--offset-y))]",
        "data-starting-style:[transform:translateY(150%)]",
        "[&[data-ending-style]:not([data-swipe-direction])]:[transform:translateY(150%)]",
        "data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-y,0px)+150%))]",
        "data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-x,0px)-150%))_translateY(var(--offset-y))]",
        "data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-x,0px)+150%))_translateY(var(--offset-y))]",
        "data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-y,0px)-150%))]",
        "data-expanded:data-ending-style:data-[swipe-direction=down]:[transform:translateY(calc(var(--toast-swipe-y,0px)+150%))]",
        "data-expanded:data-ending-style:data-[swipe-direction=left]:[transform:translateX(calc(var(--toast-swipe-x,0px)-150%))_translateY(var(--offset-y))]",
        "data-expanded:data-ending-style:data-[swipe-direction=right]:[transform:translateX(calc(var(--toast-swipe-x,0px)+150%))_translateY(var(--offset-y))]",
        "data-expanded:data-ending-style:data-[swipe-direction=up]:[transform:translateY(calc(var(--toast-swipe-y,0px)-150%))]",
        className,
      )}
      {...props}
    />
  );
}

function ToastContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="toast-content"
      className={cn(
        "flex h-full items-center gap-3 overflow-hidden p-4 transition-opacity duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] group-not-data-front/toast:opacity-0 group-data-expanded/toast:opacity-100",
        "group-data-long/toast:large-text:flex-wrap",
        className,
      )}
      {...props}
    />
  );
}

function ToastTitle({
  className,
  ...props
}: React.ComponentProps<typeof ToastPrimitive.ToastTitle>) {
  return <ToastPrimitive.ToastTitle className={cn("text-sm font-medium", className)} {...props} />;
}

function ToastDescription({
  className,
  ...props
}: React.ComponentProps<typeof ToastPrimitive.ToastDescription>) {
  return (
    <ToastPrimitive.ToastDescription
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  );
}

function ToastAction({
  className,
  render = <Button variant="outline" size="sm" />,
  ...props
}: React.ComponentProps<typeof ToastPrimitive.ToastAction>) {
  return (
    <ToastPrimitive.ToastAction render={render} className={cn("shrink-0", className)} {...props} />
  );
}

function ToastClose({
  className,
  children,
  render = <Button variant="ghost" size="icon-sm" />,
  ...props
}: React.ComponentProps<typeof ToastPrimitive.ToastClose>) {
  const { t } = useTranslation();
  return (
    <ToastPrimitive.ToastClose
      aria-label={t("toast.close")}
      render={render}
      className={cn(
        "relative shrink-0 text-muted-foreground group-data-long/toast:large-text:ms-auto after:absolute after:-inset-2 after:content-[''] hover:text-foreground",
        className,
      )}
      {...props}
    >
      {children ?? <XIcon aria-hidden="true" />}
    </ToastPrimitive.ToastClose>
  );
}

function ToastIcon({ type }: { type: string | undefined }) {
  let icon: React.ReactNode = null;

  if (type === "success") {
    icon = <CircleCheckIcon className="text-muted-foreground" aria-hidden="true" />;
  }

  if (type === "info") {
    icon = <InfoIcon aria-hidden="true" />;
  }

  if (type === "warning") {
    icon = <TriangleAlertIcon aria-hidden="true" />;
  }

  if (type === "error") {
    icon = <OctagonXIcon className="text-destructive" aria-hidden="true" />;
  }

  if (type === "loading") {
    icon = <Loader2Icon className="animate-spin" aria-hidden="true" />;
  }

  if (!icon) {
    return null;
  }

  return (
    <span
      data-slot="toast-icon"
      className="shrink-0 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4"
    >
      {icon}
    </span>
  );
}

/** Whether a control of the page itself, such as the next button, is under this point of a toast. */
function coversControl(x: number, y: number) {
  const page = document
    .elementsFromPoint(x, y)
    .find((el) => !el.closest('[data-slot="toast-region"]'));
  return !!page?.closest(
    'a[href], button, input, select, textarea, label, summary, [role="button"], [tabindex]:not([tabindex="-1"])',
  );
}

/**
 * The library stops every toast's timer while the pointer is in the region, even when the toast
 * appeared under a resting pointer, so "Changes saved" could cover the next button for good (issue
 * 902). It has no option for this. So this holds back its `pointerenter` until the pointer has moved
 * on purpose, and isn't on a page control that the toast only covers. With an error or a toast that
 * has an action on screen, it holds at once, as the library does.
 */
function hoverOnPurpose(region: HTMLElement) {
  // More than a hand's tremor, in CSS pixels.
  const onPurpose = 10;
  let at = { x: 0, y: 0 };
  let last: typeof at | undefined;
  // Where the pointer was when the toast came under it, or before it moved onto the toast.
  let from: typeof at | undefined;
  let moved = false;
  let held = false;
  let watching: ReturnType<typeof setInterval> | undefined;

  const reset = () => {
    clearInterval(watching);
    watching = from = undefined;
    moved = held = false;
  };
  const decide = () => {
    const el = document.elementFromPoint(at.x, at.y);
    const over = !!el && region.contains(el);
    const hold =
      over &&
      (!!region.querySelector('[data-slot="toast"]:not([data-only-tells])') ||
        (moved && (!!el.closest("button, a") || !coversControl(at.x, at.y))));
    if (hold !== held) {
      held = hold;
      region.dispatchEvent(
        new PointerEvent(hold ? "pointerenter" : "pointerleave", { pointerType: "mouse" }),
      );
    }
    if (!over) reset();
  };
  const track = (event: PointerEvent) => {
    if (event.pointerType === "touch") return;
    at = { x: event.clientX, y: event.clientY };
    if (event.target instanceof Element && region.contains(event.target)) {
      from ??= last;
      // A toast that comes under the pointer sends no `pointermove`, so a first one is the person's.
      moved ||= from
        ? Math.hypot(at.x - from.x, at.y - from.y) > onPurpose
        : event.type === "pointermove";
      // The page can scroll or change under a resting pointer, so look again until it leaves.
      watching ??= setInterval(decide, 250);
      decide();
    }
    if (event.type === "pointermove") last = at;
  };
  const enter = (event: PointerEvent) => {
    if (event.isTrusted && event.target === region && event.pointerType !== "touch")
      event.stopPropagation();
  };
  const leave = (event: PointerEvent) => {
    if (event.isTrusted) reset();
  };

  document.addEventListener("pointerover", track, true);
  document.addEventListener("pointermove", track, true);
  document.addEventListener("pointerenter", enter, true);
  region.addEventListener("pointerleave", leave);
  return () => {
    reset();
    document.removeEventListener("pointerover", track, true);
    document.removeEventListener("pointermove", track, true);
    document.removeEventListener("pointerenter", enter, true);
    region.removeEventListener("pointerleave", leave);
  };
}

/** Pressing a toast that only covers the control the person wants puts the toast away. */
function putAway(event: React.MouseEvent<HTMLElement>, id: string) {
  if (!event.currentTarget.matches("[data-only-tells]")) return;
  if (event.target instanceof Element && event.target.closest("button, a")) return;
  if (coversControl(event.clientX, event.clientY)) toast.dismiss(id);
}

/** Too long to sit between the icon and Close once the text is large. */
const isLong = (...parts: unknown[]) =>
  parts.filter((part) => typeof part === "string").join("").length > 40;

function Toaster({
  children,
  ...props
}: Omit<React.ComponentProps<typeof ToastPrimitive.ToastRegion>, "children"> & {
  children?: React.ReactNode;
}) {
  return (
    <>
      {children}
      <ToastRegion ref={hoverOnPurpose} {...props}>
        {(toastItem) => (
          <Toast
            data-long={isLong(toastItem.title, toastItem.description) ? "" : undefined}
            // Neither an error nor anything to press but Close.
            data-only-tells={toastItem.action || toastItem.type === "error" ? undefined : ""}
            onClick={(event) => putAway(event, toastItem.id)}
          >
            <ToastContent>
              <ToastIcon type={toastItem.type} />
              <div
                // Large text: a long message gets a row of its own, and scrolls if it must, so
                // Close stays on the screen. A short toast keeps its one row.
                className="flex min-w-0 flex-1 flex-col gap-1 group-data-long/toast:large-text:order-last group-data-long/toast:large-text:max-h-[calc(100dvh-10rem)] group-data-long/toast:large-text:basis-full group-data-long/toast:large-text:overflow-y-auto"
              >
                <ToastTitle />
                <ToastDescription />
              </div>
              <ToastAction />
              <ToastClose />
            </ToastContent>
          </Toast>
        )}
      </ToastRegion>
    </>
  );
}

export {
  Toaster,
  Toast,
  ToastAction,
  ToastClose,
  ToastContent,
  ToastDescription,
  ToastRegion,
  ToastTitle,
  createToaster,
  toast,
};

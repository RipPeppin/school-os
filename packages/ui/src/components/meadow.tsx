import { cn } from "@school-os/ui/lib/utils";

/*
 * Meadow, the product's default identity (brand/README.md). The logo keeps its own colours. The
 * petal artwork takes `primary`, so a school's accent wins over Sunlit Apricot.
 */

const lightLogo = new URL("../../../../brand/svg/horizontal-sunlit.svg", import.meta.url).href;
const darkLogo = new URL("../../../../brand/svg/horizontal-reverse.svg", import.meta.url).href;

/** The approved horizontal logo, with white lettering on dark surfaces. At least 120px wide. */
export function MeadowLogo({ className }: { className?: string }) {
  const image = { alt: "school-os", width: 492, height: 96, loading: "lazy" } as const;
  return (
    <>
      <img src={lightLogo} {...image} className={cn("h-auto w-30 dark:hidden", className)} />
      <img src={darkLogo} {...image} className={cn("hidden h-auto w-30 dark:block", className)} />
    </>
  );
}

const PETAL = "M48 39C40 36 32 24 36 14Q39 6 48 2Q57 6 60 14C64 24 56 36 48 39Z";
const ANGLES = [0, 72, 144, 216, 288];

/** Subtle decoration behind onboarding and empty states. Give the parent `relative isolate`. */
export function MeadowPetals({ className }: { className?: string }) {
  return (
    <svg
      data-slot="meadow-petals"
      aria-hidden
      viewBox="0 0 96 96"
      className={cn(
        "pointer-events-none absolute -z-10 fill-current text-primary opacity-8",
        className,
      )}
    >
      {ANGLES.map((angle) => (
        <path key={angle} d={PETAL} transform={`rotate(${angle} 48 48)`} />
      ))}
    </svg>
  );
}

/** A whole screen is loading. The petals light up in turn, or stay still with reduced motion. */
export function MeadowLoader({ label }: { label: string }) {
  return (
    <div role="status">
      <svg aria-hidden viewBox="0 0 96 96" className="size-12 fill-current text-primary">
        {ANGLES.map((angle, i) => (
          <path
            key={angle}
            d={PETAL}
            transform={`rotate(${angle} 48 48)`}
            className="animate-petal motion-reduce:animate-none"
            style={{ animationDelay: `${i * 0.2 - 1}s` }}
          />
        ))}
      </svg>
      <span className="sr-only">{label}</span>
    </div>
  );
}

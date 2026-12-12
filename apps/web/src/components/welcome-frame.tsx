import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { MeadowLogo, MeadowPetals } from "@school-os/ui/components/meadow";

/** The page around sign-in and first access, before any school screen: the product's own identity. */
export function WelcomeFrame({ children }: { children: ReactNode }) {
  const { i18n } = useTranslation();
  return (
    <main
      dir={i18n.dir()}
      className="relative isolate flex min-h-svh flex-col items-center justify-center gap-8 bg-muted p-4"
    >
      <div className="absolute inset-0 -z-10 overflow-hidden">
        <MeadowPetals className="-end-24 -top-24 size-80 sm:size-112" />
        <MeadowPetals className="-start-24 -bottom-24 size-64 sm:size-96" />
      </div>
      <MeadowLogo className="w-48" />
      {children}
    </main>
  );
}

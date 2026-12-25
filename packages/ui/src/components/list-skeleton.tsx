import { useTranslation } from "react-i18next";
import { Skeleton } from "@school-os/ui/components/skeleton";

/**
 * Placeholder rows while a list loads, so the page doesn't jump. Silent to a screen reader unless
 * `announce` is set: pass it on the one skeleton that stands for the whole page, so it says
 * "Loading…" once.
 */
export function ListSkeleton({ rows = 3, announce }: { rows?: number; announce?: boolean }) {
  const { t } = useTranslation();
  return (
    <div role={announce ? "status" : undefined} className="flex flex-col gap-2">
      {announce && <span className="sr-only">{t("common.loading")}</span>}
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-14 w-full rounded-xl" aria-hidden />
      ))}
    </div>
  );
}

import { useTranslation } from "react-i18next";
import { Skeleton } from "@school-os/ui/components/skeleton";

/** Placeholder rows while a list loads, so the page doesn't jump. A screen reader hears "Loading…". */
export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  const { t } = useTranslation();
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">{t("common.loading")}</span>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-14 w-full rounded-xl" aria-hidden />
      ))}
    </div>
  );
}

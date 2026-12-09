import { useTranslation } from "react-i18next";

type Page = "help" | "classHome" | "announcements" | "assignments" | "grades";

/** A clearly marked stand-in for a screen that a later module will provide. */
export function Placeholder({ page }: { page: Page }) {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="placeholder" className="flex max-w-prose flex-col gap-2">
      <h1 id="placeholder" className="text-2xl font-semibold">
        {t(`placeholder.${page}.title`)}
      </h1>
      <p className="text-muted-foreground">{t(`placeholder.${page}.purpose`)}</p>
      <p className="w-fit rounded-md bg-muted px-2 py-1 text-sm text-muted-foreground">
        {t("placeholder.notBuilt")}
      </p>
    </section>
  );
}

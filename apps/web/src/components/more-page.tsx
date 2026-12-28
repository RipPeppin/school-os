import { Link } from "@tanstack/react-router";
import { navFor, phonePlaces } from "@school-os/contract";
import { ChevronRightIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Page, PageHeader } from "@school-os/ui/components/page";
import { useMe } from "../core/hooks.ts";
import { childFor, manifests } from "../menu.ts";

/** The places the phone's bottom menu has no room for (issue 840), each with a line on what is there. */
export function MorePage() {
  const { t } = useTranslation();
  const me = useMe();
  const { person } = me;
  return (
    <Page width="narrow">
      <PageHeader title={t("nav.more")} />
      <ul className="@container divide-y overflow-hidden rounded-xl border bg-card">
        {phonePlaces(navFor(manifests, person), person).more.map((item) => (
          <li key={item.to}>
            <Link
              to={item.to}
              search={{ student: childFor(item.to, me) }}
              className="flex min-h-14 items-center gap-3 p-3 outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {/* Large text on a narrow phone needs the whole row for the words. */}
              <item.icon className="size-5 shrink-0 text-muted-foreground @max-[14rem]:hidden" />
              <span className="flex min-w-0 flex-1 flex-col wrap-anywhere">
                <span className="font-medium">{t(item.labelKey)}</span>
                <span className="text-sm text-muted-foreground">{t(item.hintKey)}</span>
              </span>
              <ChevronRightIcon
                aria-hidden
                className="size-4 shrink-0 rtl:rotate-180 @max-[14rem]:hidden"
              />
            </Link>
          </li>
        ))}
      </ul>
    </Page>
  );
}

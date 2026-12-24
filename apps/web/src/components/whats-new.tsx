import { useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ExternalLinkIcon,
  GaugeIcon,
  SlidersHorizontalIcon,
  SparklesIcon,
  WrenchIcon,
  XIcon,
} from "lucide-react";
import { Button } from "@school-os/ui/components/button";
import { IconTile } from "@school-os/ui/components/icon-tile";
import { SidebarMenuButton } from "@school-os/ui/components/sidebar";
import { shortDate } from "@school-os/ui/lib/format";

const icons = {
  new: SparklesIcon,
  improved: SlidersHorizontalIcon,
  faster: GaugeIcon,
  fixed: WrenchIcon,
};
const recap = import.meta.env.VITE_RECAP;
const seenKey = "school-os:recap";

function hasUnread() {
  try {
    return localStorage.getItem(seenKey) !== recap?.revision;
  } catch {
    return true;
  }
}

export function WhatsNew() {
  const { t, i18n } = useTranslation();
  const id = useId();
  const close = useRef<HTMLButtonElement>(null);
  const [unread, setUnread] = useState(hasUnread);
  if (!recap?.items.length) return null;
  const title = t("newVersion.recap");
  return (
    <>
      <SidebarMenuButton
        type="button"
        popoverTarget={id}
        tooltip={title}
        className="relative max-md:min-h-11"
      >
        <SparklesIcon aria-hidden />
        <span>{title}</span>
        {unread && (
          <span className="ms-auto size-2 shrink-0 rounded-full border border-primary bg-primary group-data-[collapsible=icon]:absolute group-data-[collapsible=icon]:end-0 group-data-[collapsible=icon]:top-0">
            <span className="sr-only">{t("newVersion.unread")}</span>
          </span>
        )}
      </SidebarMenuButton>
      <dialog
        id={id}
        aria-labelledby={`${id}-title`}
        popover="auto"
        className="fixed inset-auto start-3 bottom-3 m-0 max-h-[calc(100dvh-1.5rem)] w-96 max-w-[calc(100vw-1.5rem)] overflow-y-auto overscroll-contain rounded-xl border bg-popover text-sm wrap-anywhere text-popover-foreground shadow-xl max-md:inset-0 max-md:m-auto"
        onToggle={(event) => {
          if (event.newState !== "open") return;
          close.current?.focus();
          setUnread(false);
          try {
            localStorage.setItem(seenKey, recap.revision);
          } catch {
            // Blocked storage still lets this session clear the dot.
          }
        }}
        onBlurCapture={(event) => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
            event.currentTarget.hidePopover();
        }}
        onKeyDownCapture={(event) => {
          // The first Escape belongs to the popover, not the account sheet behind it.
          if (event.key === "Escape") event.stopPropagation();
        }}
      >
        <div className="flex items-start justify-between gap-2 px-4 pt-4">
          <div>
            <h2 id={`${id}-title`} className="font-heading text-lg font-bold">
              {title}
            </h2>
            {recap.total > recap.items.length && (
              <p className="text-muted-foreground">
                {t("newVersion.summary", { shown: recap.items.length, total: recap.total })}
              </p>
            )}
          </div>
          <Button
            ref={close}
            variant="ghost"
            size="icon"
            className="max-md:size-11"
            popoverTarget={id}
            popoverTargetAction="hide"
            aria-label={t("common.close")}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
        <ul className="flex flex-col gap-4 p-4">
          {recap.items.map((item) => (
            <li key={item.kind} className="flex items-start gap-3">
              <IconTile icon={icons[item.kind]} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs text-muted-foreground">
                  <span className="font-semibold">{t(`newVersion.${item.kind}`)}</span>
                  <time dateTime={item.date}>{shortDate(item.date)}</time>
                </div>
                <p className="font-medium">{i18n.language === "ar" ? item.ar : item.en}</p>
              </div>
            </li>
          ))}
        </ul>
        <a
          href="https://school-os-site.ayoub-abedrabbo.workers.dev/changes/"
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-11 items-center justify-between gap-2 border-t px-4 py-3 font-semibold text-primary hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {t("newVersion.timeline")}
          <span className="sr-only">{t("newVersion.newTab")}</span>
          <ExternalLinkIcon aria-hidden className="size-4 shrink-0" />
        </a>
      </dialog>
    </>
  );
}

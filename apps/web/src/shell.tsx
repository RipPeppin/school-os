import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { onlineManager } from "@tanstack/react-query";
import { Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { navFor, schoolLanguage } from "@school-os/contract";
import { useUnreadCount } from "@school-os/module-messages";
import { CloudOffIcon } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@school-os/ui/components/alert";
import { AppShell } from "@school-os/ui/components/app-shell";
import { MeadowLoader, MeadowLogo } from "@school-os/ui/components/meadow";
import { setDraftOwner } from "@school-os/ui/lib/drafts";
import { applyTheme } from "@school-os/ui/lib/theme";
import { ThemeToggle } from "@school-os/ui/components/theme-toggle";
import { AccountMenu } from "./components/account-menu.tsx";
import { CommandPalette } from "./components/command-palette.tsx";
import { FeedbackButton } from "./components/feedback-button.tsx";
import { HelpButton } from "./components/help-button.tsx";
import {
  type Listed,
  ShortcutSheet,
  useSingleKeyShortcuts,
} from "./components/keyboard-shortcuts.tsx";
import { LanguageSwitch } from "./components/language-switch.tsx";
import { NoAccess } from "./components/no-access.tsx";
import { SchoolBrand } from "./components/school-brand.tsx";
import { useMe } from "./core/hooks.ts";
import { Button } from "@school-os/ui/components/button";
import { statusIcon } from "@school-os/ui/lib/icons";
import { shortcuts } from "@school-os/ui/lib/shortcuts";
import { toast } from "@school-os/ui/components/toast";
import {
  dismissRefused,
  retryRefused,
  setQueueOwner,
  useRefusedChanges,
  useUnsentCount,
} from "./lib/device.ts";
import type { RefusedChange } from "./lib/offline-queue.ts";
import i18next, { storedLanguage } from "./lib/i18n.ts";
import { manifests } from "./menu.ts";

export function Shell() {
  return (
    <Suspense fallback={<StartFallback />}>
      <Frame />
    </Suspense>
  );
}

function Frame() {
  const { i18n } = useTranslation();
  const me = useMe();
  // Before any screen below reads a draft (useDraft reads on its first render).
  setDraftOwner(me.person.id);
  // In an effect: it updates the unsent banner, which can't change while this renders.
  useEffect(() => setQueueOwner(me.person.id), [me.person.id]);

  useEffect(() => {
    applyTheme(document.documentElement, { accentHue: me.school.accentHue });
    document.title = me.school.shortName;
  }, [me.school]);

  // The account's saved language wins over this device's (#25), but only one the school offers.
  const language = schoolLanguage(me.school, me.person.language, storedLanguage());
  useEffect(() => {
    if (language !== i18n.language) void i18n.changeLanguage(language);
  }, [language, i18n]);

  // No role yet (issue 284): one plain page, and no calls the server would refuse.
  return me.person.roles.length ? <Menu me={me} /> : <NoAccess person={me.person} />;
}

function Menu({ me }: { me: ReturnType<typeof useMe> }) {
  const { t, i18n } = useTranslation();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const unread = useUnreadCount().data?.count ?? 0;
  const items = navFor(manifests, me.person).map((item) => {
    const count = item.badge === "unread-messages" ? unread : 0;
    return {
      label: t(item.labelKey),
      href: item.to,
      icon: item.icon,
      isActive: item.to === "/" ? pathname === "/" : pathname.startsWith(item.to),
      badge: count || undefined,
      badgeLabel: count ? t("nav.unread", { count }) : undefined,
      sequence: me.singleKeyShortcuts ? item.sequence : undefined,
    };
  });
  const [sheet, setSheet] = useState<{ open: boolean; listed: Listed }>({
    open: false,
    listed: [],
  });
  const showShortcuts = (listed: Listed) => setSheet({ open: true, listed });
  useSingleKeyShortcuts(items, () => showShortcuts(shortcuts.list()));

  return (
    <AppShell
      dir={i18n.dir()}
      brand={<SchoolBrand school={me.school} />}
      nav={[{ items }]}
      renderLink={(item) => <Link to={item.href} />}
      headerActions={
        <>
          <CommandPalette goTo={items} />
          <HelpButton onShortcuts={showShortcuts} />
          <FeedbackButton />
          <LanguageSwitch />
        </>
      }
      sidebarFooter={
        <div className="flex flex-col gap-3">
          <ThemeToggle
            labels={{
              group: t("theme.group"),
              system: t("theme.system"),
              light: t("theme.light"),
              dark: t("theme.dark"),
            }}
          />
          <AccountMenu person={me.person} />
          <MeadowLogo className="m-2 group-data-[collapsible=icon]:hidden" />
        </div>
      }
      skipLinkLabel={t("common.skipToContent")}
      menuLabel={t("common.menu")}
    >
      {/* Pages not yet on the Page component get its gutters here. */}
      <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
        <OfflineNotice />
        <RefusedBanner />
        <UnsentBanner />
        <Suspense fallback={<FullPageSpinner />}>
          <Outlet />
        </Suspense>
      </div>
      <ShortcutSheet
        {...sheet}
        screens={items}
        onOpenChange={(open) => setSheet((s) => ({ ...s, open }))}
      />
    </AppShell>
  );
}

/** Shown while changes wait on this device for the connection to return (ADR 0003). */
function UnsentBanner() {
  const { t } = useTranslation();
  const count = useUnsentCount();
  if (!count) return null;
  return (
    <Alert className="mb-4">
      <CloudOffIcon aria-hidden />
      <AlertTitle>{t("offline.title")}</AlertTitle>
      <AlertDescription>{t("offline.description", { count })}</AlertDescription>
    </Alert>
  );
}

/** Unsent changes the server refused when the connection came back: the screen had shown them saved. */
function RefusedBanner() {
  const { t } = useTranslation();
  const refused = useRefusedChanges();
  if (!refused.length) return null;
  return (
    <Alert variant="destructive" className="mb-4">
      <statusIcon.destructive aria-hidden />
      <AlertTitle>{t("offline.refusedTitle")}</AlertTitle>
      <AlertDescription>
        <p>{t("offline.refusedDescription")}</p>
        <ul className="mt-2 flex flex-col gap-3">
          {refused.map((r) => (
            <li key={r.change.key} className="flex flex-col gap-2">
              <span>
                <span className="font-medium">{changeLabel(r.change.path)}</span>:{" "}
                {t(`errors.${r.kind}`)}
              </span>
              <span className="flex flex-wrap gap-2">
                <Button size="sm" variant="outline" onClick={() => retryRefused(r.change.key)}>
                  {t("offline.retry")}
                </Button>
                <Button size="sm" variant="outline" onClick={() => void copyRefusal(r)}>
                  {t("offline.copy")}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => dismissRefused(r.change.key)}>
                  {t("offline.dismiss")}
                </Button>
              </span>
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  );
}

/** What a queued change was, in the reader's language. */
function changeLabel(path: string) {
  switch (path) {
    case "attendance.take":
    case "attendance.takeGroup":
      return i18next.t("offline.what.attendance");
    case "gradebook.setResult":
      return i18next.t("offline.what.result");
    case "assignments.grade":
      return i18next.t("offline.what.grade");
    case "messaging.send":
      return i18next.t("offline.what.message");
    case "core.setLanguage":
      return i18next.t("offline.what.language");
    default:
      return i18next.t("offline.what.other");
  }
}

/** Copies what the change held, so a reply's text or a set of marks can be made again by hand. */
async function copyRefusal(r: RefusedChange) {
  const details = `${changeLabel(r.change.path)}: ${i18next.t(`errors.${r.kind}`)}\n${JSON.stringify(r.change.input, null, 2)}`;
  try {
    await navigator.clipboard.writeText(details);
    toast.add({ title: i18next.t("offline.copied") });
  } catch {
    // Clipboard blocked: the details stay on screen.
  }
}

const subscribeOnline = (onChange: () => void) => onlineManager.subscribe(onChange);
const isOnline = () => onlineManager.isOnline();

const useOnline = () => useSyncExternalStore(subscribeOnline, isOnline);

/** Opened from the cached shell with no connection (sw.js), the signed-in person waits for it. */
function StartFallback() {
  return useOnline() ? (
    <FullPageSpinner />
  ) : (
    <div className="flex min-h-[50svh] items-center justify-center px-4">
      <OfflineNotice />
    </div>
  );
}

/** Calls wait while offline: say so, at start and on every screen. */
function OfflineNotice() {
  const { t } = useTranslation();
  if (useOnline()) return null;
  return (
    <Alert className="mb-4">
      <CloudOffIcon aria-hidden />
      <AlertTitle>{t("offline.startTitle")}</AlertTitle>
      <AlertDescription className="flex flex-col items-start gap-3">
        <p>{t("offline.startDescription")}</p>
        {/* A browser can say offline when it isn't, and then never says it is back. */}
        <Button variant="outline" onClick={() => onlineManager.setOnline(true)}>
          {t("offline.retry")}
        </Button>
      </AlertDescription>
    </Alert>
  );
}

function FullPageSpinner() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-[50svh] items-center justify-center">
      <MeadowLoader label={t("common.loading")} />
    </div>
  );
}

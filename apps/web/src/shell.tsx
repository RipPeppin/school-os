import { DirectionProvider } from "@base-ui/react/direction-provider";
import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { Suspense, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { navFor } from "@school-os/contract";
import { useUnreadCount } from "@school-os/module-messages";
import { AppShell } from "@school-os/ui/components/app-shell";
import { Spinner } from "@school-os/ui/components/spinner";
import { ThemeToggle } from "@school-os/ui/components/theme-toggle";
import { AccountMenu } from "./components/account-menu.tsx";
import { FeedbackButton } from "./components/feedback-button.tsx";
import { HelpButton } from "./components/help-button.tsx";
import { LanguageSwitch } from "./components/language-switch.tsx";
import { SchoolBrand } from "./components/school-brand.tsx";
import { useMe } from "./core/hooks.ts";
import { manifests } from "./menu.ts";

export function Shell() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <Frame />
    </Suspense>
  );
}

function Frame() {
  const { t, i18n } = useTranslation();
  const me = useMe();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const unread = useUnreadCount().data?.count ?? 0;

  // The school's one accent colour (ADR 0006): the tokens read --brand-hue.
  useEffect(() => {
    document.documentElement.style.setProperty("--brand-hue", String(me.school.accentHue));
    document.title = me.school.shortName;
  }, [me.school]);

  // The account's saved language wins over this device's stored choice (#25).
  const saved = me.person.language;
  useEffect(() => {
    if (saved && saved !== i18n.language) void i18n.changeLanguage(saved);
  }, [saved, i18n]);

  const items = navFor(manifests, me.person).map((item) => {
    const count = item.badge === "unread-messages" ? unread : 0;
    return {
      label: t(item.labelKey),
      href: item.to,
      icon: item.icon,
      isActive: item.to === "/" ? pathname === "/" : pathname.startsWith(item.to),
      badge: count || undefined,
      badgeLabel: count ? t("nav.unread", { count }) : undefined,
    };
  });

  return (
    // Menus, sheets and popovers flip for right-to-left languages.
    <DirectionProvider direction={i18n.dir()}>
      <AppShell
        brand={<SchoolBrand school={me.school} />}
        nav={[{ items }]}
        renderLink={(item) => <Link to={item.href} />}
        headerActions={
          <>
            <HelpButton />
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
          </div>
        }
        skipLinkLabel={t("common.skipToContent")}
        menuLabel={t("common.menu")}
      >
        {/* Pages not yet on the Page component get its gutters here. */}
        <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:py-8">
          <Suspense fallback={<FullPageSpinner />}>
            <Outlet />
          </Suspense>
        </div>
      </AppShell>
    </DirectionProvider>
  );
}

function FullPageSpinner() {
  return (
    <div className="flex min-h-[50svh] items-center justify-center">
      <Spinner />
    </div>
  );
}

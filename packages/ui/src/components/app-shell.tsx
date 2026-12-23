import * as React from "react";
import { CircleUserRoundIcon } from "lucide-react";

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "./sidebar";
import { TooltipProvider } from "./tooltip";
import { useIsMobile } from "../hooks/use-mobile";
import { cn } from "../lib/utils";

export type NavItem = {
  label: string;
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  isActive?: boolean;
  /** Count shown at the end of the row, e.g. unread messages. */
  badge?: number | undefined;
  /** What the count means, read out with the link, e.g. "3 unread". */
  badgeLabel?: string | undefined;
};

export type NavGroup = { label?: string; items: NavItem[] };

type AppShellProps = {
  /** School logo and name, top of the sidebar. */
  brand: React.ReactNode;
  nav: NavGroup[];
  /** Phones: the five places at most on the bottom menu, which replaces `nav` there (issue 840). */
  bar?: NavItem[];
  /** Screen-reader name of the bottom menu. */
  barLabel?: string;
  /** Phones: the button that still opens the sheet, for the school, theme and account. */
  accountLabel?: string;
  /**
   * Renders a nav link for the app's router, e.g.
   * `(item) => <Link to={item.href} />`. Defaults to a plain <a>.
   */
  renderLink?: (item: NavItem) => React.ReactElement;
  /** Breadcrumbs or the current module's name, in the top bar. */
  header?: React.ReactNode;
  /** Top-bar end: search, notifications, user menu. */
  headerActions?: React.ReactNode;
  /** Sidebar bottom: account menu, theme toggle. */
  sidebarFooter?: React.ReactNode;
  /** Page footer under the content. */
  footer?: React.ReactNode;
  skipLinkLabel?: string;
  /** Screen-reader name of the button that opens and closes the sidebar. */
  menuLabel?: string;
  /** Page direction. UI SDK reads it from the page; the sidebar needs it to pick its side. */
  dir?: "ltr" | "rtl";
  children: React.ReactNode;
};

const defaultLink = (item: NavItem) => <a href={item.href} />;

/**
 * The one frame every signed-in screen uses: skip link, collapsible sidebar
 * (a sheet on phones), top bar, main landmark and footer. Modules add nav
 * items and page content; they never build their own header or sidebar.
 */
export function AppShell({
  brand,
  nav,
  bar = [],
  barLabel = "Menu",
  accountLabel = "Account and theme",
  renderLink = defaultLink,
  header,
  headerActions,
  sidebarFooter,
  footer,
  skipLinkLabel = "Skip to main content",
  menuLabel,
  dir = "ltr",
  children,
}: AppShellProps) {
  const mobile = useIsMobile();
  // The sidebar's side is physical: put it at the start edge for right-to-left languages.
  const side = dir === "rtl" ? "right" : "left";
  return (
    <TooltipProvider>
      <SidebarProvider>
        <a
          href="#main"
          className="sr-only z-50 rounded-md bg-background px-3 py-2 text-foreground ring-2 ring-ring focus:not-sr-only focus:fixed focus:start-2 focus:top-2"
        >
          {skipLinkLabel}
        </a>
        <Sidebar collapsible="icon" side={side}>
          <SidebarHeader>{brand}</SidebarHeader>
          <SidebarContent>
            {/* The navigation landmark, so screen readers can jump to the menu. */}
            <nav className="max-md:hidden">
              {nav.map((group, i) => (
                <SidebarGroup key={group.label ?? i}>
                  {group.label && <SidebarGroupLabel>{group.label}</SidebarGroupLabel>}
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {group.items.map((item) => (
                        <SidebarMenuItem key={item.href}>
                          <NavMenuButton
                            render={renderLink(item)}
                            isActive={item.isActive ?? false}
                            aria-current={item.isActive ? "page" : undefined}
                            tooltip={item.label}
                          >
                            <item.icon />
                            <span>{item.label}</span>
                            {item.badgeLabel && <span className="sr-only">{item.badgeLabel}</span>}
                          </NavMenuButton>
                          {item.badge ? (
                            <SidebarMenuBadge aria-hidden={!!item.badgeLabel}>
                              {item.badge > 99 ? "99+" : item.badge}
                            </SidebarMenuBadge>
                          ) : null}
                        </SidebarMenuItem>
                      ))}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
              ))}
            </nav>
          </SidebarContent>
          {sidebarFooter && <SidebarFooter>{sidebarFooter}</SidebarFooter>}
          <SidebarRail />
        </Sidebar>
        <SidebarInset className="min-w-0">
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4 max-sm:gap-1 large-text:gap-0.5 large-text:px-2">
            <SidebarTrigger
              className="-ms-1 max-md:size-11"
              label={mobile ? accountLabel : menuLabel}
            >
              {mobile ? <CircleUserRoundIcon className="size-5" /> : undefined}
            </SidebarTrigger>
            <div className="min-w-0 flex-1">{header}</div>
            {/* Scrolls in itself at large text sizes: a wider page would push the phone menu off screen. */}
            {headerActions && (
              <div className="relative -m-1 flex min-w-0 items-center gap-2 overflow-x-auto p-1 max-sm:gap-1 large-text:gap-0.5">
                {headerActions}
              </div>
            )}
          </header>
          <main
            id="main"
            tabIndex={-1}
            className="flex-1 pb-[calc(var(--phone-bar,0px)+var(--phone-dock,0px))] outline-none"
          >
            {children}
          </main>
          {footer && (
            <footer className="border-t px-4 py-4 text-sm text-muted-foreground sm:px-6">
              {footer}
            </footer>
          )}
          {mobile && <PhoneBar items={bar} label={barLabel} renderLink={renderLink} />}
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

/** The phone's menu, where a thumb reaches: an icon and a word for each place. */
function PhoneBar({
  items,
  label,
  renderLink,
}: {
  items: NavItem[];
  label: string;
  renderLink: (item: NavItem) => React.ReactElement;
}) {
  const ref = React.useRef<HTMLElement>(null);
  // Its height changes with text size and wrapping, so what sits above it reads the measured value.
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const root = document.documentElement;
    const observer = new ResizeObserver(
      () => root.style.setProperty("--phone-bar", `${el.offsetHeight}px`), // design-system-allow: a measured height, not a theme value
    );
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--phone-bar");
    };
  }, []);
  // A menu that is away when a press begins stays away until the press and its click are over. Coming
  // back in between would move what is under the pointer, such as Send, and lose the click.
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    let timer: ReturnType<typeof setTimeout>;
    const down = new Set<number>();
    const press = (e: PointerEvent) => {
      // A new first finger means no other is down, so a lift that was never reported can't stick.
      if (e.isPrimary) down.clear();
      down.add(e.pointerId);
      clearTimeout(timer);
      if (!el.offsetHeight) el.dataset["held"] = "";
    };
    // A touch tap moves focus and clicks just after the finger lifts.
    const release = (e: PointerEvent) => {
      down.delete(e.pointerId);
      if (down.size) return;
      timer = setTimeout(() => delete el.dataset["held"], 200);
    };
    addEventListener("pointerdown", press, true);
    addEventListener("pointerup", release, true);
    addEventListener("pointercancel", release, true);
    return () => {
      clearTimeout(timer);
      removeEventListener("pointerdown", press, true);
      removeEventListener("pointerup", release, true);
      removeEventListener("pointercancel", release, true);
    };
  }, []);
  return (
    <nav
      ref={ref}
      data-phone-bar=""
      aria-label={label}
      className="fixed inset-x-0 bottom-0 z-20 border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden print:hidden"
    >
      <ul className="flex">
        {items.map((item) => {
          const link = renderLink(item);
          return (
            // Equal shares, except that a long word gets the width it needs.
            <li key={item.href} className="flex flex-1">
              {React.cloneElement(
                link as React.ReactElement<React.ComponentProps<"a">>,
                {
                  className:
                    "flex min-h-14 w-full flex-col items-center justify-start gap-0.5 py-1.5 text-center text-[length:min(0.75rem,3.75vw)] leading-tight text-muted-foreground outline-none focus-visible:ring-3 focus-visible:ring-ring focus-visible:ring-inset aria-[current=page]:font-bold aria-[current=page]:text-foreground",
                  ...(item.isActive && { "aria-current": "page" }),
                },
                // The pill and the bold word mark the current place without relying on colour.
                <span
                  key="icon"
                  className={cn(
                    // Grows with the screen, not the text: large text would push places off the edge.
                    "relative flex h-7 w-[min(3rem,14vw)] items-center justify-center rounded-full",
                    item.isActive && "bg-primary/15 ring-1 ring-primary",
                  )}
                >
                  <item.icon className="size-5" />
                  {item.badge ? (
                    <span
                      aria-hidden={!!item.badgeLabel}
                      className="absolute -top-1 end-0 rounded-full bg-primary px-1 text-[length:min(0.6875rem,3.4vw)] leading-snug font-bold text-primary-foreground tabular-nums"
                    >
                      {item.badge > 99 ? "99+" : item.badge}
                    </span>
                  ) : null}
                </span>,
                // Whole words only: large text grows these less than the page, and a word still too
                // long is cut on screen while a screen reader gets all of it.
                <span key="label" className="w-full overflow-hidden text-ellipsis">
                  {item.label}
                </span>,
                item.badgeLabel && (
                  <span key="unread" className="sr-only">
                    {item.badgeLabel}
                  </span>
                ),
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** A menu link that also closes the phone sheet, since the page behind it changes. */
function NavMenuButton(props: React.ComponentProps<typeof SidebarMenuButton>) {
  const { isMobile, setOpenMobile } = useSidebar();
  return (
    <SidebarMenuButton
      {...props}
      onClick={(event) => {
        props.onClick?.(event);
        if (isMobile) setOpenMobile(false);
      }}
    />
  );
}

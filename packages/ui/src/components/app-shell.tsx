import * as React from "react";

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
            <nav>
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
        <SidebarInset>
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center gap-2 border-b bg-background px-4">
            <SidebarTrigger className="-ms-1" label={menuLabel} />
            <div className="min-w-0 flex-1">{header}</div>
            {headerActions && <div className="flex items-center gap-2">{headerActions}</div>}
          </header>
          <main id="main" tabIndex={-1} className="flex-1 outline-none">
            {children}
          </main>
          {footer && (
            <footer className="border-t px-4 py-4 text-sm text-muted-foreground sm:px-6">
              {footer}
            </footer>
          )}
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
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

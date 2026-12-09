import { Link, Outlet } from "@tanstack/react-router";
import {
  BookOpenIcon,
  CalendarIcon,
  CircleHelpIcon,
  CircleUserIcon,
  InboxIcon,
  KanbanSquareIcon,
  LayoutDashboardIcon,
  MenuIcon,
  MessageSquareIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { useMe } from "@school-os/module-dashboard";
import { useUnreadCount } from "@school-os/module-messages";
import { Avatar, AvatarFallback } from "@school-os/ui/components/avatar";
import { Button } from "@school-os/ui/components/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  useSidebar,
} from "@school-os/ui/components/sidebar";
import { PrefsProvider } from "./prefs.tsx";

// Placeholder until the in-app feedback form exists. Stays on every screen until beta ends (docs/releasing.md).
export const FEEDBACK_URL = "https://github.com/Today20092/school-os/issues/new";

const NAV = [
  { to: "/", label: "Dashboard", Icon: LayoutDashboardIcon, exact: true },
  { to: "/classes", label: "Classes", Icon: BookOpenIcon, exact: false },
  { to: "/calendar", label: "Calendar", Icon: CalendarIcon, exact: false },
  { to: "/inbox", label: "Inbox", Icon: InboxIcon, exact: false },
  { to: "/projects", label: "Projects", Icon: KanbanSquareIcon, exact: false },
  { to: "/help", label: "Help", Icon: CircleHelpIcon, exact: false },
] as const;

// Wide screens: icon over a short label, Canvas-style. In the phone sheet (data-mobile): icon beside label.
const railItem =
  "h-auto flex-col gap-1 rounded-none px-1 py-3 text-center text-xs ring-inset hover:bg-rail-foreground/10 hover:text-rail-foreground active:bg-rail-foreground/10 active:text-rail-foreground data-[status=active]:bg-rail-active data-[status=active]:text-rail-active-foreground data-[status=active]:hover:bg-rail-active data-[status=active]:hover:text-rail-active-foreground data-[status=active]:focus-visible:ring-rail-active-foreground [&>svg]:size-6! in-data-[mobile=true]:flex-row in-data-[mobile=true]:gap-3 in-data-[mobile=true]:rounded-md in-data-[mobile=true]:px-3 in-data-[mobile=true]:text-start in-data-[mobile=true]:text-base";

const darkIconButton =
  "size-11 border-transparent text-rail-foreground hover:bg-rail-foreground/10 hover:text-rail-foreground focus-visible:ring-rail-foreground focus-visible:ring-offset-rail sm:size-11 [&_svg]:size-6! [&_svg]:opacity-100!";

const railWidth: CSSProperties & Record<"--sidebar-width", string> = {
  "--sidebar-width": "5.25rem",
};

export function Shell() {
  return (
    <PrefsProvider>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 focus:not-sr-only focus:fixed focus:start-2 focus:top-2"
      >
        Skip to content
      </a>
      {/* Pinned open: the rail has no collapse control on wide screens. */}
      <SidebarProvider open style={railWidth}>
        <AppSidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <PhoneBar />
          <SidebarInset id="main" tabIndex={-1} className="px-4 py-6 outline-none md:px-8">
            <div className="mx-auto w-full max-w-6xl">
              <Outlet />
            </div>
          </SidebarInset>
        </div>
      </SidebarProvider>
    </PrefsProvider>
  );
}

function AppSidebar() {
  const { isMobile, setOpenMobile } = useSidebar();
  const close = () => setOpenMobile(false);

  return (
    <Sidebar>
      <SidebarHeader className="p-0">
        {isMobile ? (
          <div className="flex h-14 items-center justify-between px-2">
            <span className="px-2 font-bold">school-os</span>
            <Button
              aria-label="Close menu"
              className={darkIconButton}
              onClick={close}
              size="icon"
              variant="ghost"
            >
              <XIcon aria-hidden="true" />
            </Button>
          </div>
        ) : (
          <Link
            to="/"
            className="flex flex-col items-center gap-0.5 px-1 py-4 text-center outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset"
          >
            <span className="text-sm leading-tight font-bold">school-os</span>
            <span className="text-[0.6875rem] opacity-80">Fake data</span>
          </Link>
        )}
      </SidebarHeader>
      <SidebarContent>
        <nav aria-label="Main">
          <SidebarMenu className="gap-0 in-data-[mobile=true]:gap-1 in-data-[mobile=true]:px-2">
            <SidebarMenuItem>
              <SidebarMenuButton
                className={railItem}
                onClick={close}
                render={<Link to="/account" />}
              >
                <AccountAvatar />
                <span>Account</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
            {NAV.map(({ to, label, Icon, exact }) => (
              <SidebarMenuItem key={to}>
                <SidebarMenuButton
                  className={railItem}
                  onClick={close}
                  render={<Link to={to} activeOptions={{ exact }} />}
                >
                  <Icon aria-hidden="true" strokeWidth={1.75} />
                  <span>{label}</span>
                  {to === "/inbox" && <UnreadBadge />}
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </nav>
      </SidebarContent>
      <SidebarFooter className="mt-auto p-0 in-data-[mobile=true]:p-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              className={railItem}
              render={
                <a
                  href={FEEDBACK_URL}
                  target="_blank"
                  rel="noreferrer"
                  aria-label="Feedback (opens GitHub in a new tab)"
                />
              }
            >
              <MessageSquareIcon aria-hidden="true" strokeWidth={1.75} />
              <span>Feedback</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}

/** Unread conversations, read out as part of the Inbox link's name. Top corner of the icon on the rail; end of the row in the phone sheet. */
function UnreadBadge() {
  const count = useUnreadCount().data?.count ?? 0;
  if (count === 0) return null;
  return (
    <span className="absolute top-1.5 start-[calc(50%+0.25rem)] min-w-5 rounded-full bg-primary px-1.5 text-center text-xs leading-5 font-semibold text-primary-foreground in-data-[mobile=true]:static in-data-[mobile=true]:ms-auto">
      {count > 99 ? "99+" : count}
      <span className="sr-only"> unread</span>
    </span>
  );
}

/** The signed-in person's initials; a plain icon until they load. No photos. */
function AccountAvatar() {
  const me = useMe();
  if (!me.data) return <CircleUserIcon aria-hidden="true" strokeWidth={1.75} />;
  return (
    <Avatar aria-hidden="true" className="size-6 bg-transparent">
      <AvatarFallback className="bg-rail-active-foreground text-[0.625rem] font-semibold text-rail-active">
        {me.data.givenName[0]}
        {me.data.familyName[0]}
      </AvatarFallback>
    </Avatar>
  );
}

/** Phones: a top bar whose menu button opens the rail as a sheet. */
function PhoneBar() {
  const { openMobile, setOpenMobile } = useSidebar();
  const menu = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // The sheet isn't opened by a Base UI trigger, so return focus to the menu button ourselves.
  useEffect(() => {
    if (wasOpen.current && !openMobile) menu.current?.focus();
    wasOpen.current = openMobile;
  }, [openMobile]);

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-2 bg-rail px-2 text-rail-foreground md:hidden">
      <Button
        ref={menu}
        aria-label="Menu"
        aria-expanded={openMobile}
        className={darkIconButton}
        onClick={() => setOpenMobile(true)}
        size="icon"
        variant="ghost"
      >
        <MenuIcon aria-hidden="true" />
      </Button>
      <Link
        to="/"
        className="rounded-md px-1 font-bold outline-none focus-visible:ring-2 focus-visible:ring-rail-foreground"
      >
        school-os
      </Link>
      <span className="text-xs opacity-80">Fake data</span>
      <a
        href={FEEDBACK_URL}
        target="_blank"
        rel="noreferrer"
        aria-label="Feedback (opens GitHub in a new tab)"
        className="ms-auto grid size-11 place-items-center rounded-md outline-none hover:bg-rail-foreground/10 focus-visible:ring-2 focus-visible:ring-rail-foreground"
      >
        <MessageSquareIcon aria-hidden="true" className="size-6" strokeWidth={1.75} />
      </a>
    </header>
  );
}

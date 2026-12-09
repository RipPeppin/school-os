import { Link, Outlet } from "@tanstack/react-router";
import {
  BookOpenIcon,
  CalendarIcon,
  CircleHelpIcon,
  CircleUserIcon,
  InboxIcon,
  LayoutDashboardIcon,
  MenuIcon,
  MessageSquareIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState } from "react";
import { cn } from "@school-os/ui/lib/utils";
import { PrefsProvider } from "./prefs.tsx";

// Placeholder until the in-app feedback form exists. Stays on every screen until beta ends (docs/releasing.md).
export const FEEDBACK_URL = "https://github.com/Today20092/school-os/issues/new";

const NAV = [
  { to: "/account", label: "Account", Icon: CircleUserIcon, exact: false },
  { to: "/", label: "Dashboard", Icon: LayoutDashboardIcon, exact: true },
  { to: "/classes", label: "Classes", Icon: BookOpenIcon, exact: false },
  { to: "/calendar", label: "Calendar", Icon: CalendarIcon, exact: false },
  { to: "/inbox", label: "Inbox", Icon: InboxIcon, exact: false },
  { to: "/help", label: "Help", Icon: CircleHelpIcon, exact: false },
] as const;

const itemBase =
  "outline-none focus-visible:ring-3 focus-visible:ring-ring hover:bg-rail-foreground/10 data-[status=active]:bg-rail-active data-[status=active]:text-rail-active-foreground";

export function Shell() {
  return (
    <PrefsProvider>
      <a
        href="#main"
        className="sr-only z-50 rounded-md bg-background px-3 py-2 focus:not-sr-only focus:fixed focus:start-2 focus:top-2"
      >
        Skip to content
      </a>
      <div className="min-h-svh md:flex">
        <Rail />
        <PhoneBar />
        <main id="main" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 outline-none md:px-8">
          <div className="mx-auto max-w-6xl">
            <Outlet />
          </div>
        </main>
      </div>
    </PrefsProvider>
  );
}

/** Wide screens: a narrow dark rail with an icon and a short label per destination. */
function Rail() {
  return (
    <aside className="sticky top-0 hidden h-svh w-21 shrink-0 flex-col items-stretch overflow-y-auto bg-rail text-rail-foreground md:flex">
      <Link
        to="/"
        className="flex flex-col items-center gap-0.5 px-1 py-4 text-center outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        <span className="text-sm leading-tight font-bold">school-os</span>
        <span className="text-[0.6875rem] opacity-80">Fake data</span>
      </Link>
      <nav aria-label="Main" className="flex-1">
        <ul className="flex flex-col">
          {NAV.map(({ to, label, Icon, exact }) => (
            <li key={to}>
              <Link
                to={to}
                activeOptions={{ exact }}
                className={cn("flex flex-col items-center gap-1 px-1 py-3 text-xs", itemBase)}
              >
                <Icon aria-hidden="true" className="size-6" strokeWidth={1.75} />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <FeedbackLink className="flex flex-col items-center gap-1 px-1 py-3 text-xs" />
    </aside>
  );
}

/** Phones: a top bar whose menu button opens the same destinations in a drawer. */
function PhoneBar() {
  const drawer = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  const show = () => {
    drawer.current?.showModal();
    setOpen(true);
  };
  const close = () => drawer.current?.close();

  return (
    <header className="sticky top-0 z-40 flex h-14 items-center gap-2 bg-rail px-2 text-rail-foreground md:hidden">
      <button
        type="button"
        aria-label="Menu"
        aria-expanded={open}
        aria-controls="main-drawer"
        onClick={show}
        className={cn("grid size-11 place-items-center rounded-md", itemBase)}
      >
        <MenuIcon aria-hidden="true" />
      </button>
      <Link
        to="/"
        className="rounded-md px-1 font-bold outline-none focus-visible:ring-3 focus-visible:ring-ring"
      >
        school-os
      </Link>
      <span className="text-xs opacity-80">Fake data</span>
      <FeedbackLink
        className="ms-auto flex size-11 items-center justify-center rounded-md"
        iconOnly
      />
      {/* Escape and the close button are the keyboard ways out; a backdrop tap is the pointer shortcut. */}
      {/* oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <dialog
        ref={drawer}
        id="main-drawer"
        aria-label="Main menu"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          // A click on the dialog itself is a click on the backdrop; a click on a link navigates, so close too.
          if (
            e.target === e.currentTarget ||
            (e.target instanceof Element && e.target.closest("a"))
          )
            close();
        }}
        className="fixed inset-y-0 start-0 end-auto m-0 h-full max-h-none w-72 max-w-[85vw] bg-rail p-0 text-rail-foreground backdrop:bg-rail/70"
      >
        <div className="flex h-full flex-col">
          <div className="flex h-14 items-center justify-between px-2">
            <span className="px-2 font-bold">school-os</span>
            <button
              type="button"
              aria-label="Close menu"
              autoFocus
              onClick={close}
              className={cn("grid size-11 place-items-center rounded-md", itemBase)}
            >
              <XIcon aria-hidden="true" />
            </button>
          </div>
          <nav aria-label="Main" className="flex-1 overflow-y-auto">
            <ul className="flex flex-col gap-1 px-2">
              {NAV.map(({ to, label, Icon, exact }) => (
                <li key={to}>
                  <Link
                    to={to}
                    activeOptions={{ exact }}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-3 text-base",
                      itemBase,
                    )}
                  >
                    <Icon aria-hidden="true" className="size-6" strokeWidth={1.75} />
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </dialog>
    </header>
  );
}

function FeedbackLink({ className, iconOnly = false }: { className: string; iconOnly?: boolean }) {
  return (
    <a
      href={FEEDBACK_URL}
      target="_blank"
      rel="noreferrer"
      aria-label="Feedback (opens GitHub in a new tab)"
      className={cn(itemBase, className)}
    >
      <MessageSquareIcon aria-hidden="true" className="size-6" strokeWidth={1.75} />
      {!iconOnly && "Feedback"}
    </a>
  );
}

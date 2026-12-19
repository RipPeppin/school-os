import { PrinterIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
import { toast } from "@school-os/ui/components/toast";
import { useShortcut } from "@school-os/ui/lib/shortcuts";
import { Button } from "@school-os/ui/components/button";

/** The school's print settings (the contract's PrintSettings, issue 672). */
type PrintSettings = { paperSize: "letter" | "a4"; confidentialLine: boolean };

/** A CSS string literal: the browser shows it as typed, quotes and backslashes included. */
const cssString = (text: string) => `"${text.replace(/[\\"]/g, "\\$&").replace(/\n/g, " ")}"`;

/**
 * The page rule for a printout: paper size, margins and, in browsers that draw page margins
 * (Chrome and Edge 131+), page numbers and the confidential line on every page. Others ignore the
 * margin boxes; the header still says it once.
 */
export function pageRule(paper: PrintSettings["paperSize"], pageOf: string, confidential?: string) {
  // pageOf holds the markers {page} and {pages}, already translated around them.
  const numbers = pageOf
    .split(/(\{pages?\})/)
    .filter(Boolean)
    .map((part) =>
      part === "{page}" ? "counter(page)" : part === "{pages}" ? "counter(pages)" : cssString(part),
    )
    .join(" ");
  const box = (content: string) => `{ content: ${content}; font-size: 8pt; color: GrayText; }`;
  return [
    `@page { size: ${paper === "a4" ? "A4" : "letter"}; margin: 0.6in 0.6in 0.75in;`,
    ` @bottom-right ${box(numbers)}`,
    confidential ? ` @bottom-left ${box(cssString(confidential))}` : "",
    "}",
  ].join("");
}

/**
 * What goes on paper when someone prints this screen (issue 672). Only this prints: the app around it
 * never does (globals.css, data-print-report). It carries the school's name, the title, the date
 * it was printed and, when `personalData` is set and the school keeps the line on, a
 * confidentiality line. Put a `PrintButton` in the page header; Ctrl+P prints the same.
 */
export function PrintDocument({
  schoolName,
  title,
  settings,
  personalData = false,
  logo,
  children,
}: {
  schoolName: string;
  title: React.ReactNode;
  /**
   * The school's settings, freshly asked for. Until they arrive, or if asking failed, paper says so
   * and carries nothing else: a printout never goes out on settings the principal has changed.
   */
  settings: PrintSettings | "loading" | "failed";
  /** The printout shows student or family details. */
  personalData?: boolean;
  /** Only official papers (report cards, certificates) show the school's logo. */
  logo?: string;
  children: React.ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const ready = typeof settings === "object";
  // Until the settings are in, assume the line is on: the message prints, never student details.
  const confidential = personalData && (!ready || settings.confidentialLine);
  const isVerified = useSyncExternalStore(verified.subscribe, () => verified.on);
  // Today's date at print time, not when the page opened: a page left open overnight still
  // prints today. flushSync puts it on the page before the browser lays the printout out.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const refresh = () => flushSync(() => setNow(new Date()));
    window.addEventListener("beforeprint", refresh);
    return () => window.removeEventListener("beforeprint", refresh);
  }, []);
  const printed = new Intl.DateTimeFormat(i18n.language, { dateStyle: "long" }).format(now);
  return createPortal(
    <article data-print-report className="hidden text-sm print:block">
      <style>
        {pageRule(
          ready ? settings.paperSize : "letter",
          t("print.pageOf", { page: "{page}", pages: "{pages}" }),
          confidential && isVerified ? t("print.confidential") : undefined,
        )}
      </style>
      {/* Only a print the Print button prepared shows the contents, header included (it sets
          data-print-verified after asking the server again); the browser's own menu gets a note
          to use the button, and nothing the page last showed. */}
      <div data-print-content>
        <header className="mb-6 flex flex-col gap-1 border-b pb-3">
          <div className="flex items-center gap-3">
            {logo && <img src={logo} alt="" className="h-12 w-auto" />}
            <p className="font-semibold" dir="auto">
              {schoolName}
            </p>
          </div>
          <h1 className="text-xl font-bold [overflow-wrap:anywhere]" dir="auto">
            {title}
          </h1>
          <p className="text-xs">{t("print.printed", { date: printed })}</p>
          {confidential && <p className="text-xs font-semibold">{t("print.confidential")}</p>}
        </header>
        {ready ? (
          children
        ) : (
          <p>{t(settings === "loading" ? "print.settingsLoading" : "print.settingsFailed")}</p>
        )}
      </div>
      <p data-print-unverified>{t("print.useButton")}</p>
    </article>,
    document.body,
  );
}

/**
 * For a printable screen while its data loads or after it failed: paper carries only the note to
 * use the Print button, never the app with what it last showed (issue 672).
 */
export function PrintPlaceholder() {
  return (
    <PrintDocument schoolName="" title="" settings="loading">
      {null}
    </PrintDocument>
  );
}

/** Set on <body> while a print the Print button prepared is on its way to paper. */
const VERIFIED = "data-print-verified";

/**
 * Whether a print the Print button prepared is under way, for what CSS can't gate: the page
 * margin's confidential line, which an unverified print leaves off along with everything else.
 */
const verified = {
  on: false,
  listeners: new Set<() => void>(),
  set(on: boolean) {
    if (on) document.body.setAttribute(VERIFIED, "");
    else document.body.removeAttribute(VERIFIED);
    if (on === verified.on) return;
    verified.on = on;
    for (const l of verified.listeners) l();
  },
  subscribe(l: () => void) {
    verified.listeners.add(l);
    return () => verified.listeners.delete(l);
  },
};

/**
 * The one Print button, for a page header's actions (issue 672). It asks the server again for what
 * the printout shows (`refresh`) and prints only once all of it came back, so paper never carries
 * data older than the click; offline or on a failure it says so and prints nothing:
 * a late order, a renamed meal or a changed school setting. Ctrl+P does the same while it's on
 * the page. `disabled` while the printout's data first loads.
 */
export function PrintButton({
  disabled = false,
  refresh,
}: {
  disabled?: boolean;
  /** Asks the server again for everything the printout shows; `true` once all of it came back by `deadline`. */
  refresh: (deadline: number) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // Read after each await: whether this screen is still here, and whether its data is loaded.
  const live = useRef({ mounted: true, ready: !disabled });
  live.current.ready = !disabled;
  useEffect(() => {
    live.current.mounted = true;
    const done = () => verified.set(false);
    window.addEventListener("afterprint", done);
    return () => {
      live.current.mounted = false;
      window.removeEventListener("afterprint", done);
      done();
    };
  }, []);
  const print = useEffectEvent(async () => {
    if (busy) return;
    setBusy(true);
    verified.set(false);
    // Going offline at any point cancels this print; a later click asks again.
    let dropped = !navigator.onLine;
    const drop = () => (dropped = true);
    window.addEventListener("offline", drop);
    // The whole refresh gets ten seconds: a print never fires on its own later, say on reconnect.
    const deadline = Date.now() + 10_000;
    // One deadline for all of it: the refresh, what it starts, and the screen catching up.
    const fresh = await Promise.race([
      refresh(deadline).catch(() => false),
      new Promise<false>((late) => setTimeout(() => late(false), deadline - Date.now())),
    ]);
    // Wait for what the refresh found, such as a new week's list.
    while (fresh && !dropped && !live.current.ready && Date.now() < deadline)
      await new Promise((next) => setTimeout(next, 50));
    // Let the refreshed data reach the page before the browser lays the printout out.
    await new Promise((next) => setTimeout(next, 50));
    // The person left this screen meanwhile: printing now would print another one.
    window.removeEventListener("offline", drop);
    // The screen gone (left, or swapped for its error state), offline, failed, still loading or
    // past the deadline: nothing prints from what the page had before, and the person is told.
    if (
      !live.current.mounted ||
      !fresh ||
      dropped ||
      !live.current.ready ||
      Date.now() > deadline
    ) {
      if (live.current.mounted) setBusy(false);
      toast.error(t("print.notFresh"));
      return;
    }
    setBusy(false);
    // flushSync: the margin's confidential line is on the page before the browser lays it out.
    flushSync(() => verified.set(true));
    window.print();
  });
  // Ctrl+P (⌘P) refreshes first too, also inside a sheet: the shortcut belongs to the button's layer.
  useShortcut(disabled ? null : "mod+p", () => void print(), {
    description: t("print.button"),
    layer: button,
  });
  return (
    <Button
      variant="outline"
      size="sm"
      className="print:hidden"
      ref={button}
      loading={busy}
      disabled={disabled}
      onClick={() => void print()}
    >
      <PrinterIcon data-icon="inline-start" aria-hidden />
      {t("print.button")}
    </Button>
  );
}

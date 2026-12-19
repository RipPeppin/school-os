import { PrinterIcon } from "lucide-react";
import { useEffect, useEffectEvent, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { useTranslation } from "react-i18next";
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
          confidential ? t("print.confidential") : undefined,
        )}
      </style>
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
    </article>,
    document.body,
  );
}

/**
 * The one Print button, for a page header's actions (issue 672). It asks the server again for what
 * the printout shows (`refresh`), then prints, so paper never carries data older than the click:
 * a late order, a renamed meal or a changed school setting. Ctrl+P does the same while it's on
 * the page. `disabled` while the printout's data first loads.
 */
export function PrintButton({
  disabled = false,
  refresh,
}: {
  disabled?: boolean;
  refresh: () => Promise<unknown>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const print = useEffectEvent(async () => {
    if (busy) return;
    setBusy(true);
    // A failed refresh still prints: the printout then says what didn't load, never stale data.
    await refresh().catch(() => undefined);
    // Let the refreshed data reach the page before the browser lays the printout out.
    await new Promise((done) => setTimeout(done, 50));
    setBusy(false);
    window.print();
  });
  // Ctrl+P (⌘P) refreshes first too, instead of printing what the page last loaded.
  useShortcut(disabled ? null : "mod+p", () => void print(), { description: t("print.button") });
  return (
    <Button
      variant="outline"
      size="sm"
      className="print:hidden"
      disabled={disabled || busy}
      onClick={() => void print()}
    >
      <PrinterIcon data-icon="inline-start" aria-hidden />
      {t("print.button")}
    </Button>
  );
}

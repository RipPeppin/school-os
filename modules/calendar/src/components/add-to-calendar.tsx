import { CalendarPlusIcon, CopyIcon, DownloadIcon, RssIcon } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { SectionId } from "@school-os/contract";
import { Button, buttonVariants } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { PageSection } from "@school-os/ui/components/page";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { Skeleton } from "@school-os/ui/components/skeleton";
import {
  useCalendarFeedLink,
  useCalendarFile,
  useCalendarSections,
  useResetCalendarFeed,
} from "../hooks.ts";

/** Fetches an iCal file and hands it to the browser to save. */
export function useDownloadCalendar() {
  const file = useCalendarFile();
  const download = (input: Parameters<typeof file.mutate>[0]) =>
    file.mutate(input, {
      onSuccess: ({ filename, ics }) => {
        const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar;charset=utf-8" }));
        Object.assign(document.createElement("a"), { href: url, download: filename }).click();
        URL.revokeObjectURL(url);
      },
    });
  return { download, isPending: file.isPending, isError: file.isError };
}

/** Puts school dates in the calendar people already open (#36): a private feed link, or a file to import. */
export function AddToCalendar() {
  const { t } = useTranslation();
  const file = useDownloadCalendar();
  return (
    <PageSection title={t("calendar.add.title")} description={t("calendar.add.description")}>
      <div className="flex flex-col items-start gap-2">
        <FeedLink />
        <Button
          variant="outline"
          onClick={() => file.download({ scope: "me" })}
          disabled={file.isPending}
        >
          <DownloadIcon data-icon="inline-start" aria-hidden="true" />
          {t("calendar.add.mine")}
        </Button>
        <Button
          variant="ghost"
          onClick={() => file.download({ scope: "public" })}
          disabled={file.isPending}
        >
          <DownloadIcon data-icon="inline-start" aria-hidden="true" />
          {t("calendar.add.school")}
        </Button>
      </div>
      {file.isError && <ErrorText>{t("calendar.add.failed")}</ErrorText>}
      <p className="text-sm text-muted-foreground">{t("calendar.add.snapshot")}</p>
    </PageSection>
  );
}

/** The private iCal feed (#36): a secret link to copy or open in a calendar app, and a reset. */
function FeedLink() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [sectionId, setSectionId] = useState<SectionId>();
  const sections = useCalendarSections();
  const feed = useCalendarFeedLink(open, sectionId);
  const reset = useResetCalendarFeed();
  const off = !!feed.error && "code" in feed.error && feed.error.code === "FORBIDDEN";
  const options = [
    { value: "", label: t("calendar.feed.mine") },
    ...(sections.data ?? []).map((s) => ({ value: s.id as string, label: s.courseName })),
  ];
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        setConfirming(false);
        setCopied(false);
      }}
    >
      <Button onClick={() => setOpen(true)}>
        <RssIcon data-icon="inline-start" aria-hidden="true" />
        {t("calendar.feed.button")}
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("calendar.feed.title")}</DialogTitle>
          <DialogDescription>{t("calendar.feed.description")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {options.length > 1 && (
            <Field>
              <FieldLabel htmlFor="feed-which">{t("calendar.feed.which")}</FieldLabel>
              <Select
                items={options}
                value={sectionId ?? ""}
                onValueChange={(v) => {
                  setSectionId(sections.data?.find((s) => s.id === v)?.id);
                  setConfirming(false);
                  setCopied(false);
                }}
              >
                <SelectTrigger id="feed-which" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {options.map((o) => (
                    <SelectItem key={o.value} value={o.value}>
                      <bdi>{o.label}</bdi>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {feed.isPending ? (
            <Skeleton className="h-9" />
          ) : feed.isError ? (
            <p role="alert" className="text-sm">
              {off ? t("calendar.feed.off") : t("calendar.feed.loadFailed")}
            </p>
          ) : (
            <div className="flex gap-2">
              <Input
                readOnly
                dir="ltr"
                aria-label={t("calendar.feed.label")}
                value={feed.data.url}
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button variant="outline" onClick={() => void copy(feed.data.url)}>
                <CopyIcon data-icon="inline-start" aria-hidden="true" />
                {copied ? t("calendar.feed.copied") : t("calendar.feed.copy")}
              </Button>
            </div>
          )}
          {feed.data && (
            <a
              className={buttonVariants({ variant: "outline" })}
              href={feed.data.url.replace(/^https?:/, "webcal:")}
            >
              <CalendarPlusIcon data-icon="inline-start" aria-hidden="true" />
              {t("calendar.feed.subscribe")}
            </a>
          )}
          <output className="sr-only">{copied ? t("calendar.feed.copiedStatus") : ""}</output>
          <p className="text-sm">
            <strong>{t("calendar.feed.private")}</strong> {t("calendar.feed.privateDetail")}
          </p>
        </div>
        {reset.isError && <ErrorText>{t("calendar.feed.resetFailed")}</ErrorText>}
        <DialogFooter>
          {confirming ? (
            <>
              <p className="text-sm sm:me-auto">{t("calendar.feed.resetWarning")}</p>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                {t("calendar.feed.cancel")}
              </Button>
              <Button
                variant="danger"
                disabled={reset.isPending}
                onClick={() =>
                  reset.mutate(sectionId ? { sectionId } : {}, {
                    onSuccess: () => {
                      setConfirming(false);
                      setCopied(false);
                    },
                  })
                }
              >
                {t("calendar.feed.reset")}
              </Button>
            </>
          ) : (
            <Button variant="destructive" disabled={!feed.data} onClick={() => setConfirming(true)}>
              {t("calendar.feed.reset")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

import { useSourceTarget } from "@school-os/ui/lib/source-target";
import { errorKind, holds, StaffLinkInput, type StaffLink } from "@school-os/contract";
import { ExternalLinkIcon, PinIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@school-os/ui/components/dialog";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Field, FieldError, FieldLabel } from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { toast } from "@school-os/ui/components/toast";
import { shortDate } from "@school-os/ui/lib/format";
import { cn } from "@school-os/ui/lib/utils";

import { useAddLink, useMe, usePinLink, useRemoveLink, useStaffLinks } from "../hooks.ts";

/** About eight links keep the home page short; the rest wait behind "Show all". */
const SHOWN = 8;

/**
 * Where to find the school's forms, folders and outside tools (issue 486). The office adds a link
 * for all staff or one staff group, optionally until a last day; anyone can pin one for themself.
 * Self-contained, so it can become a home widget (issues 436–439).
 */
export function StaffLinks() {
  const { t } = useTranslation();
  const me = useMe();
  const links = useStaffLinks();
  const target = useSourceTarget();
  const [all, setAll] = useState(false);
  const sharer = holds(me.person, "shareLinks");
  const list = links.data?.links;
  const groupName = (id: string | undefined) =>
    id ? (links.data?.groups.find((g) => g.id === id)?.name ?? "") : t("home.links.allStaff");
  return (
    <PageSection
      title={t("home.links.title")}
      actions={sharer && links.data && <AddLinkButton groups={links.data.groups} />}
    >
      {!list ? (
        links.isError ? (
          <QueryError kind={errorKind(links.error)} onRetry={links.refetch} />
        ) : (
          <ListSkeleton rows={3} />
        )
      ) : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {sharer ? t("home.links.noneYetSharer") : t("home.links.noneYet")}
        </p>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <ul className="flex w-full flex-col divide-y rounded-xl border bg-card">
            {(all
              ? list
              : list.filter((link, i) => i < SHOWN || "ref" in target("link-" + link.id))
            ).map((link) => (
              <LinkRow
                key={link.id}
                link={link}
                audience={sharer ? groupName(link.groupId) : undefined}
                removable={sharer}
              />
            ))}
          </ul>
          {list.length > SHOWN && (
            <Button variant="ghost" size="sm" onClick={() => setAll((a) => !a)}>
              {all ? t("home.links.showFewer") : t("home.links.showAll", { count: list.length })}
            </Button>
          )}
        </div>
      )}
    </PageSection>
  );
}

function LinkRow({
  link,
  audience,
  removable,
}: {
  link: StaffLink;
  /** Who it is for, shown to people who add links. */
  audience: string | undefined;
  removable: boolean;
}) {
  const { t } = useTranslation();
  const target = useSourceTarget();
  const pin = usePinLink();
  const remove = useRemoveLink();
  const [confirming, setConfirming] = useState(false);
  const meta = [audience, link.endsOn && t("home.links.until", { date: shortDate(link.endsOn) })]
    .filter(Boolean)
    .join(" · ");
  return (
    <li {...target("link-" + link.id)} className="flex items-start gap-1 p-3 large-text:flex-wrap">
      <span className="flex min-w-0 flex-1 flex-col large-text:min-w-24">
        <a
          href={link.url}
          target="_blank"
          rel="noreferrer"
          className="flex max-w-full items-center gap-1.5 self-start font-medium hover:underline"
        >
          <span
            dir="auto"
            className="truncate large-text:min-w-0 large-text:break-words large-text:whitespace-normal"
          >
            {link.title}
          </span>
          <ExternalLinkIcon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
          <span className="sr-only">{t("home.links.newTab")}</span>
        </a>
        {link.note && (
          <span dir="auto" className="text-sm text-muted-foreground">
            {link.note}
          </span>
        )}
        {meta && <span className="text-sm text-muted-foreground">{meta}</span>}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-pressed={link.pinned}
        aria-label={t("home.links.pin", { title: link.title })}
        disabled={pin.isPending}
        onClick={() =>
          pin.mutate(
            { id: link.id, pinned: !link.pinned },
            { onError: () => toast.add({ title: t("home.links.notChanged"), type: "error" }) },
          )
        }
      >
        <PinIcon className={cn(link.pinned && "fill-current")} aria-hidden />
      </Button>
      {removable && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={t("home.links.remove", { title: link.title })}
          onClick={() => setConfirming(true)}
        >
          <Trash2Icon aria-hidden />
        </Button>
      )}
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("home.links.removeTitle", { title: link.title })}</DialogTitle>
            <DialogDescription>{t("home.links.removeWarning")}</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-wrap items-center">
            {remove.isError && (
              <ErrorText className="me-auto">{t("home.links.notChanged")}</ErrorText>
            )}
            <Button variant="ghost" onClick={() => setConfirming(false)}>
              {t("home.links.cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() =>
                remove.mutate(
                  { id: link.id },
                  {
                    onSuccess: () => {
                      toast.add({ title: t("home.links.removed") });
                      setConfirming(false);
                    },
                  },
                )
              }
            >
              {t("home.links.removeConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </li>
  );
}

const EMPTY = { title: "", url: "", note: "", groupId: "", endsOn: "" };

function AddLinkButton({ groups }: { groups: { id: string; name: string }[] }) {
  const { t } = useTranslation();
  const { today } = useMe();
  const add = useAddLink();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState<{ title?: string | undefined; url?: string | undefined }>(
    {},
  );
  const set = (field: keyof typeof EMPTY) => (value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    if (field === "title" || field === "url") setErrors((e) => ({ ...e, [field]: undefined }));
  };
  const audiences = [
    { value: "", label: t("home.links.allStaff") },
    ...groups.map((g) => ({ value: g.id, label: g.name })),
  ];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const found = {
      title: form.title.trim() ? undefined : t("home.links.errors.title"),
      url: StaffLinkInput.shape.url.safeParse(form.url.trim()).success
        ? undefined
        : t("home.links.errors.url"),
    };
    setErrors(found);
    const first = found.title ? "title" : found.url ? "url" : undefined;
    if (first) {
      document.getElementById(`link-${first}`)?.focus();
      return;
    }
    add.mutate(
      {
        title: form.title,
        url: form.url.trim(),
        ...(form.note.trim() && { note: form.note }),
        ...(form.groupId && { groupId: form.groupId }),
        ...(form.endsOn && { endsOn: form.endsOn }),
      },
      {
        onSuccess: () => {
          toast.add({ title: t("home.links.added") });
          setForm(EMPTY);
          setOpen(false);
        },
      },
    );
  };

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
        <PlusIcon data-icon="inline-start" aria-hidden />
        {t("home.links.add")}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>{t("home.links.add")}</DialogTitle>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="link-title">{t("home.links.titleLabel")}</FieldLabel>
              <Input
                id="link-title"
                dir="auto"
                maxLength={120}
                value={form.title}
                onChange={(e) => set("title")(e.target.value)}
                aria-invalid={!!errors.title || undefined}
                aria-describedby={errors.title ? "link-title-error" : undefined}
              />
              {errors.title && <FieldError id="link-title-error">{errors.title}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="link-url">{t("home.links.urlLabel")}</FieldLabel>
              <Input
                id="link-url"
                type="url"
                dir="ltr"
                inputMode="url"
                placeholder="https://"
                maxLength={2000}
                value={form.url}
                onChange={(e) => set("url")(e.target.value)}
                aria-invalid={!!errors.url || undefined}
                aria-describedby={errors.url ? "link-url-error" : undefined}
              />
              {errors.url && <FieldError id="link-url-error">{errors.url}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="link-note">
                {t("home.links.noteLabel")}{" "}
                <span className="font-normal text-muted-foreground">
                  {t("home.links.optional")}
                </span>
              </FieldLabel>
              <Input
                id="link-note"
                dir="auto"
                maxLength={200}
                value={form.note}
                onChange={(e) => set("note")(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="link-audience">{t("home.links.audienceLabel")}</FieldLabel>
              <Select
                items={audiences}
                value={form.groupId}
                onValueChange={(v) => set("groupId")(v ?? "")}
              >
                <SelectTrigger id="link-audience" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {audiences.map((a) => (
                    <SelectItem key={a.value} value={a.value}>
                      {a.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="link-ends">
                {t("home.links.endsLabel")}{" "}
                <span className="font-normal text-muted-foreground">
                  {t("home.links.optional")}
                </span>
              </FieldLabel>
              <Input
                id="link-ends"
                type="date"
                min={today}
                className="w-auto self-start"
                value={form.endsOn}
                onChange={(e) => set("endsOn")(e.target.value)}
              />
            </Field>
            <DialogFooter className="flex-wrap items-center">
              {add.isError && <ErrorText className="me-auto">{t("home.links.notAdded")}</ErrorText>}
              <Button variant="ghost" type="button" onClick={() => setOpen(false)}>
                {t("home.links.cancel")}
              </Button>
              <Button type="submit" disabled={add.isPending}>
                {t("home.links.add")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}

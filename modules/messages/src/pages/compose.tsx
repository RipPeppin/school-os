import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { errorKind, searchKey, type RecipientClass } from "@school-os/contract";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { Input } from "@school-os/ui/components/input";
import { QueryError } from "@school-os/ui/components/query-error";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { Textarea } from "@school-os/ui/components/textarea";
import { toast } from "@school-os/ui/components/toast";
import { saveWithDraft, useDraft, useDraftReceipt } from "@school-os/ui/lib/drafts";
import { isSendKey } from "@school-os/ui/lib/send-keys";
import { statusIcon } from "@school-os/ui/lib/icons";
import { useGroupFamilies, useStart } from "../hooks.ts";
import {
  BackLink,
  EnterHint,
  LabeledSelect,
  useEnterSends,
  useNameList,
  usePersonName,
} from "./parts.tsx";

type Errors = Partial<Record<"sectionId" | "to" | "subject" | "body", string | undefined>>;

/** New message: pick a class, then students. Each family gets its own conversation. */
export function Compose({
  classes,
  family,
  group,
}: {
  classes: RecipientClass[];
  family?: { section: string; student: string } | undefined;
  /** Writing to a group's families: no class to pick, and everyone chosen to start with. */
  group?: { id: string; name: string; students: RecipientClass["students"] } | undefined;
}) {
  const { t } = useTranslation();
  const name = usePersonName();
  const nameList = useNameList();
  const navigate = useNavigate();
  const start = useStart();
  const enterSends = useEnterSends();
  // Preselected only if the server offers that family.
  const offered = classes.find(
    (c) =>
      c.section.id === family?.section &&
      c.students.some((s) => s.student.id === family.student && s.guardians.length > 0),
  );
  const [sectionId, setSectionId] = useState<string>(offered?.section.id ?? "");
  const [to, setTo] = useState<Set<string>>(
    new Set(
      group?.students.flatMap((s) => (s.guardians.length ? [s.student.id] : [])) ??
        (offered && family ? [family.student] : []),
    ),
  );
  const [filter, setFilter] = useState("");
  const [subject, setSubject] = useDraft("compose:subject");
  const [body, setBody] = useDraft("compose:body");
  useDraftReceipt("compose:subject", () => {
    setSubject("");
    setBody("");
  });
  const [errors, setErrors] = useState<Errors>({});
  const students =
    group?.students ?? classes.find((c) => c.section.id === sectionId)?.students ?? [];
  // A fixed field drops its error at once; the rest wait for the next Send.
  const clear = (key: keyof Errors) => setErrors((prev) => ({ ...prev, [key]: undefined }));

  const toggle = (id: string, on: boolean) => {
    if (on) clear("to");
    setTo((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (start.isPending) return;
    const found: Errors = {};

    if (!group && !sectionId) found.sectionId = t("messages.errors.class");
    if (to.size === 0) found.to = t("messages.errors.to");
    if (!subject.trim()) found.subject = t("messages.errors.subject");
    if (!body.trim()) found.body = t("messages.errors.body");
    setErrors(found);
    const firstError = Object.keys(found)[0];
    if (firstError) {
      document.getElementById(`compose-${firstError}`)?.focus();
      return;
    }
    // The form shows a failed send from `start.isError`.
    saveWithDraft({ "compose:subject": subject, "compose:body": body }, () =>
      start.mutateAsync(
        {
          ...(group ? { groupId: group.id } : { sectionId }),
          studentIds: [...to],
          subject,
          body,
        },
        {
          onSuccess: (threads) => {
            toast.add({ title: t("messages.started", { count: threads.length }) });
            void navigate({ to: "/inbox", search: threads[0] ? { c: threads[0].id } : {} });
          },
        },
      ),
    ).catch(() => {});
  };

  const terms = searchKey(filter).split(" ");
  // Only filter the current class's eligible households. Never suggest a global match here.
  const shown = students.filter((r) =>
    [r.student, ...r.guardians, ...r.unreachable].some((p) => {
      const text = searchKey(p.givenName + " " + p.familyName + " " + (p.arabicName ?? ""));
      return terms.every((term) => text.includes(term));
    }),
  );

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-labelledby="compose-title"
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-col gap-2">
        <BackLink />
        <h2 id="compose-title" className="font-heading text-lg font-bold">
          {t("messages.newMessage")}
        </h2>
      </div>

      {group ? (
        <p className="text-sm">
          <bdi>{t("messages.toGroup", { group: group.name })}</bdi>
        </p>
      ) : (
        <div className="flex flex-col gap-1.5">
          <LabeledSelect
            id="compose-sectionId"
            label={t("messages.class")}
            value={sectionId}
            onChange={(v) => {
              setSectionId(v);
              clear("sectionId");
              setTo(new Set());
            }}
            options={[
              { value: "", label: t("messages.chooseClass") },
              ...classes.map((c) => ({ value: c.section.id, label: c.section.courseName })),
            ]}
            invalid={!!errors.sectionId}
            describedBy={errors.sectionId ? "compose-sectionId-error" : undefined}
          />
          <FieldError id="compose-sectionId-error">{errors.sectionId}</FieldError>
        </div>
      )}

      <fieldset
        id="compose-to"
        tabIndex={-1}
        aria-describedby="compose-to-hint compose-to-error"
        className="flex flex-col gap-2 outline-none"
      >
        <legend className="mb-1 text-sm font-medium">
          {t("messages.to")}
          {to.size > 0 && (
            <span className="font-normal text-muted-foreground">
              {" "}
              {t("messages.chosen", { count: to.size })}
            </span>
          )}
        </legend>
        <p id="compose-to-hint" className="text-sm text-muted-foreground">
          {t("messages.familyHint")}
        </p>
        {!group && !sectionId ? (
          <p className="text-sm text-muted-foreground">{t("messages.chooseClassFirst")}</p>
        ) : (
          <>
            <Input
              type="search"
              aria-label={t("messages.findPeople")}
              placeholder={t("messages.findPeople")}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <ul className="max-h-72 overflow-y-auto rounded-md border p-1">
              {shown.map((r) => (
                <li key={r.student.id}>
                  <label
                    htmlFor={`compose-to-${r.student.id}`}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded px-2 py-1 hover:bg-accent"
                  >
                    <Checkbox
                      id={`compose-to-${r.student.id}`}
                      checked={to.has(r.student.id)}
                      disabled={r.guardians.length === 0}
                      onCheckedChange={(on) => toggle(r.student.id, on)}
                    />
                    <span className="flex min-w-0 flex-col">
                      <span>{name(r.student)}</span>
                      {r.guardians.length > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {t("messages.parents", { names: r.guardians.map(name).join(", ") })}
                        </span>
                      )}
                      {r.unreachable.length > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {t("messages.unreachable", { names: nameList(r.unreachable) })}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              ))}
              {shown.length === 0 && (
                <li className="p-2 text-sm text-muted-foreground">{t("messages.noPeople")}</li>
              )}
            </ul>
          </>
        )}
        <FieldError id="compose-to-error">{errors.to}</FieldError>
      </fieldset>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="compose-subject" className="text-sm font-medium">
          {t("messages.subject")}
        </label>
        <Input
          id="compose-subject"
          dir="auto"
          maxLength={200}
          value={subject}
          onChange={(e) => {
            setSubject(e.target.value);
            clear("subject");
          }}
          aria-invalid={!!errors.subject || undefined}
          aria-describedby={errors.subject ? "compose-subject-error" : undefined}
        />
        <FieldError id="compose-subject-error">{errors.subject}</FieldError>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="compose-body" className="text-sm font-medium">
          {t("messages.message")}
        </label>
        <Textarea
          id="compose-body"
          dir="auto"
          rows={6}
          maxLength={5000}
          value={body}
          onChange={(e) => {
            setBody(e.target.value);
            clear("body");
          }}
          onKeyDown={(e) => {
            if (!isSendKey(e, enterSends)) return;
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }}
          aria-invalid={!!errors.body || undefined}
          aria-describedby={
            errors.body ? "compose-body-hint compose-body-error" : "compose-body-hint"
          }
        />
        <EnterHint id="compose-body-hint" />
        <FieldError id="compose-body-error">{errors.body}</FieldError>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-3">
        {start.isError && <ErrorText className="me-auto">{t("messages.notSentKept")}</ErrorText>}
        <Button variant="ghost" type="button" onClick={() => void navigate({ to: "/inbox" })}>
          {t("messages.cancel")}
        </Button>
        <Button type="submit" disabled={start.isPending}>
          {start.isPending ? t("messages.sending") : t("messages.send")}
        </Button>
      </div>
    </form>
  );
}

/** A new message to a group's families, from the group's page (issue 962). */
export function GroupCompose({ groupId }: { groupId: string }) {
  const { t } = useTranslation();
  const { name, group, families } = useGroupFamilies(groupId);
  // Only without data: a failed refresh must not throw away what was typed.
  if (name === undefined || !families.data) {
    const failed = group.error ?? families.error;
    if (!failed) return <Skeleton className="h-48 rounded-xl" />;
    return (
      <>
        <BackLink />
        <QueryError
          kind={errorKind(failed)}
          onRetry={() => void Promise.all([group.refetch(), families.refetch()])}
        />
      </>
    );
  }
  const { students } = families.data;
  if (!students.some((s) => s.guardians.length))
    return (
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <BackLink />
        <p>{t("messages.groupNone")}</p>
      </div>
    );
  return <Compose key={groupId} classes={[]} group={{ id: groupId, name, students }} />;
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  if (!children) return null;
  return (
    <p id={id} className="flex items-center gap-1.5 text-sm text-destructive">
      <statusIcon.destructive aria-hidden="true" className="size-4 shrink-0" />
      {children}
    </p>
  );
}

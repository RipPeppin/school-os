import { useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import type { Class, Recipient } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { Checkbox } from "@school-os/ui/components/checkbox";
import { Input } from "@school-os/ui/components/input";
import { Skeleton } from "@school-os/ui/components/skeleton";
import { Textarea } from "@school-os/ui/components/textarea";
import { useRecipients, useSend } from "../hooks.ts";
import { BackLink, fullName } from "./parts.tsx";

const GROUPS: { role: Recipient["role"]; label: string }[] = [
  { role: "teacher", label: "Teachers" },
  { role: "student", label: "Students" },
  { role: "guardian", label: "Parents and guardians" },
];

type Errors = Partial<Record<"classId" | "to" | "subject" | "body", string | undefined>>;

/** New message: pick a class, then people from it. Each family gets its own conversation. */
export function Compose({ classes }: { classes: Class[] }) {
  const navigate = useNavigate();
  const send = useSend();
  const [classId, setClassId] = useState("");
  const [to, setTo] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState<Errors>({});
  const recipients = useRecipients(classId || undefined);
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
    const found: Errors = {};
    if (!classId) found.classId = "Choose a class.";
    if (to.size === 0) found.to = "Choose at least one person.";
    if (!subject.trim()) found.subject = "Add a subject.";
    if (!body.trim()) found.body = "Write a message.";
    setErrors(found);
    const firstError = Object.keys(found)[0];
    if (firstError) return document.getElementById(`compose-${firstError}`)?.focus();
    send.mutate(
      { classId, recipientIds: [...to], subject, body },
      {
        onSuccess: ([first]) =>
          void navigate({ to: "/inbox", search: first ? { c: first.id } : {} }),
      },
    );
  };

  const q = filter.trim().toLowerCase();
  const matches = (r: Recipient) =>
    !q || `${fullName(r.person)} ${r.child ? fullName(r.child) : ""}`.toLowerCase().includes(q);

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-labelledby="compose-title"
      className="flex h-full flex-col"
    >
      <div className="flex flex-col gap-2 border-b p-4">
        <BackLink />
        <h2 id="compose-title" className="text-xl font-semibold">
          New message
        </h2>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <Field id="compose-classId" label="Class" error={errors.classId}>
          <select
            id="compose-classId"
            value={classId}
            onChange={(e) => {
              setClassId(e.target.value);
              clear("classId");
              setTo(new Set());
            }}
            aria-invalid={!!errors.classId || undefined}
            aria-describedby={errors.classId ? "compose-classId-error" : undefined}
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">Choose a class</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>

        <fieldset
          id="compose-to"
          tabIndex={-1}
          aria-describedby="compose-to-hint compose-to-error"
          className="flex flex-col gap-2 outline-none"
        >
          <legend className="mb-1 text-sm font-medium">
            To
            {to.size > 0 && (
              <span className="font-normal text-muted-foreground"> ({to.size} chosen)</span>
            )}
          </legend>
          <p id="compose-to-hint" className="text-sm text-muted-foreground">
            Each family gets its own conversation, so families never see each other's names.
          </p>
          {!classId ? (
            <p className="text-sm text-muted-foreground">Choose a class to see its people.</p>
          ) : recipients.isPending ? (
            <Skeleton className="h-40" />
          ) : recipients.isError ? (
            <p role="alert" className="text-sm">
              Couldn't load this class's people.
            </p>
          ) : (
            <>
              <Input
                type="search"
                aria-label="Find people"
                placeholder="Find people"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
              <div className="max-h-72 overflow-y-auto rounded-md border p-2">
                {GROUPS.map(({ role, label }) => {
                  const group = recipients.data.filter((r) => r.role === role && matches(r));
                  if (group.length === 0) return null;
                  return (
                    <fieldset key={role} className="mb-2 last:mb-0">
                      <legend className="px-1 py-1 text-xs font-semibold text-muted-foreground uppercase">
                        {label}
                      </legend>
                      <ul>
                        {group.map((r) => (
                          <li key={r.person.id}>
                            <label className="flex min-h-9 cursor-pointer items-center gap-2 rounded px-1 hover:bg-accent">
                              <Checkbox
                                checked={to.has(r.person.id)}
                                onCheckedChange={(on) => toggle(r.person.id, on)}
                              />
                              <span>
                                {fullName(r.person)}
                                {r.child && (
                                  <span className="text-muted-foreground">
                                    {" "}
                                    · parent of {r.child.givenName}
                                  </span>
                                )}
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    </fieldset>
                  );
                })}
              </div>
            </>
          )}
          {errors.to && (
            <p id="compose-to-error" className="text-sm text-destructive-foreground">
              {errors.to}
            </p>
          )}
        </fieldset>

        <Field id="compose-subject" label="Subject" error={errors.subject}>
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
        </Field>

        <Field id="compose-body" label="Message" error={errors.body}>
          <Textarea
            id="compose-body"
            dir="auto"
            rows={6}
            value={body}
            onChange={(e) => {
              setBody(e.target.value);
              clear("body");
            }}
            aria-invalid={!!errors.body || undefined}
            aria-describedby={errors.body ? "compose-body-error" : undefined}
          />
        </Field>
      </div>

      <div className="flex items-center justify-end gap-3 border-t p-4">
        {send.isError && (
          <p role="alert" className="me-auto text-sm text-destructive-foreground">
            Couldn't send. Your message is still here; try again.
          </p>
        )}
        <Button variant="ghost" type="button" onClick={() => void navigate({ to: "/inbox" })}>
          Cancel
        </Button>
        <Button type="submit" disabled={send.isPending}>
          {send.isPending ? "Sending…" : "Send"}
        </Button>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm text-destructive-foreground">
          {error}
        </p>
      )}
    </div>
  );
}

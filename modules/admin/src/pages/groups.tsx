import { useState } from "react";
import {
  groupMayHave,
  mayChangeAccessOf,
  mayManageGroup,
  mayManageRole,
  type GroupMembers,
  type Person,
  type StaffGroup,
} from "@school-os/contract";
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
import {
  Field,
  FieldError,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@school-os/ui/components/field";
import { Input } from "@school-os/ui/components/input";
import { PageSection } from "@school-os/ui/components/page";
import { toast } from "@school-os/ui/components/toast";
import { useTranslation } from "react-i18next";

import { useFormat } from "../format.ts";
import { useDeleteGroup, useMe, useSaveGroup } from "../hooks.ts";
import { useRoleText } from "../role-text.ts";
import {
  Choices,
  draftOf,
  finishScope,
  GradeChoices,
  Radios,
  ScopePicker,
  type ScopeDraft,
} from "./scope-picker.tsx";
import type { School } from "./staff-access.tsx";

/** Staff who get the same roles together (issue 382). */
export function GroupsSection({ school, people }: { school: School; people: Person[] }) {
  const { t } = useTranslation();
  const text = useRoleText();
  const { gradeName } = useFormat();
  const me = useMe();
  const [editing, setEditing] = useState<StaffGroup | "new" | null>(null);
  const who = (members: GroupMembers) => {
    switch (members.kind) {
      case "people":
        return t("permissions.members_people");
      case "teachers":
        return t("permissions.members_teachers");
      case "gradeTeachers":
        return t("permissions.teachersOf", {
          grades: text.list(members.gradeLevels.toSorted((a, b) => a - b).map(gradeName)),
        });
      default:
        return members satisfies never;
    }
  };
  return (
    <PageSection title={t("permissions.groups")} description={t("permissions.groupsHelp")}>
      {school.groups.length > 0 && (
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {school.groups.map((group) => {
            const roles = school.roles.filter((r) => group.roles.some((g) => g.roleId === r.id));
            return (
              <li key={group.id} className="flex flex-wrap items-start justify-between gap-3 p-4">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-medium">
                    <bdi>{group.name}</bdi>
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {who(group.members)} ·{" "}
                    {t("permissions.inGroup", { count: group.memberIds.length })}
                  </p>
                  <ul className="text-sm">
                    {group.roles.map(({ roleId, scope }) => {
                      const role = roles.find((r) => r.id === roleId);
                      return (
                        role && (
                          <li key={roleId}>
                            {t("permissions.from", {
                              role: text.roleName(role),
                              scope: text.scope(scope, school.sections),
                            })}
                          </li>
                        )
                      );
                    })}
                  </ul>
                  {group.roles.length === 0 && (
                    <p className="text-sm">{t("permissions.groupNoRole")}</p>
                  )}
                </div>
                {mayManageGroup(me.person, roles, new Set(group.memberIds)) && (
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={t("permissions.editRole", { role: group.name })}
                    onClick={() => setEditing(group)}
                  >
                    {t("permissions.edit")}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Button variant="outline" className="self-start" onClick={() => setEditing("new")}>
        {t("permissions.newGroup")}
      </Button>
      {editing && (
        <GroupDialog
          group={editing === "new" ? undefined : editing}
          school={school}
          people={people}
          onClose={() => setEditing(null)}
        />
      )}
    </PageSection>
  );
}

function GroupDialog({
  group,
  school,
  people,
  onClose,
}: {
  group: StaffGroup | undefined;
  school: School;
  people: Person[];
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const text = useRoleText();
  const { personName } = useFormat();
  const me = useMe();
  const save = useSaveGroup();
  const remove = useDeleteGroup();
  const [name, setName] = useState(group?.name ?? "");
  const [kind, setKind] = useState<GroupMembers["kind"]>(group?.members.kind ?? "people");
  const [personIds, setPersonIds] = useState(
    group?.members.kind === "people" ? group.members.personIds : [],
  );
  const [gradeLevels, setGradeLevels] = useState(
    group?.members.kind === "gradeTeachers" ? group.members.gradeLevels : [],
  );
  const [scopes, setScopes] = useState<Record<string, ScopeDraft>>(
    Object.fromEntries((group?.roles ?? []).map((r) => [r.roleId, draftOf(r.scope)])),
  );
  const [nameError, setNameError] = useState<string>();
  const [missing, setMissing] = useState<string>();
  const roles = school.roles.filter(
    (r) => mayManageRole(me.person, r) && groupMayHave({ kind }, r),
  );

  const submit = () => {
    const wanted = name.trim();
    const taken = school.groups.some(
      (g) => g.id !== group?.id && g.name.toLowerCase() === wanted.toLowerCase(),
    );
    if (!wanted || taken) {
      setNameError(t(wanted ? "permissions.groupNameTaken" : "permissions.groupNameNeeded"));
      document.getElementById("group-name")?.focus();
      return;
    }
    if (kind === "gradeTeachers" && gradeLevels.length === 0) {
      setMissing(t("permissions.pickGrade"));
      return;
    }
    const given: StaffGroup["roles"] = [];
    for (const role of roles) {
      const draft = scopes[role.id];
      if (!draft) continue;
      const { scope, missing: pick } = finishScope(draft);
      if (!scope) {
        setMissing(`${text.roleName(role)}: ${t(pick)}`);
        return;
      }
      given.push({ roleId: role.id, scope });
    }
    const members: GroupMembers =
      kind === "people"
        ? { kind, personIds }
        : kind === "gradeTeachers"
          ? { kind, gradeLevels }
          : { kind };
    save.mutate(
      { ...(group && { id: group.id }), name: wanted, members, roles: given },
      {
        onSuccess: () => {
          toast.add({ title: t("permissions.roleSaved", { role: wanted }), type: "success" });
          onClose();
        },
      },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
        <form
          noValidate
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {group ? t("permissions.editRole", { role: group.name }) : t("permissions.newGroup")}
            </DialogTitle>
            <DialogDescription>{t("permissions.groupHelp")}</DialogDescription>
          </DialogHeader>
          <Field data-invalid={!!nameError || undefined}>
            <FieldLabel htmlFor="group-name">{t("permissions.groupName")}</FieldLabel>
            <Input
              id="group-name"
              dir="auto"
              maxLength={60}
              value={name}
              aria-invalid={!!nameError || undefined}
              aria-describedby={nameError ? "group-name-error" : undefined}
              onChange={(e) => {
                setName(e.target.value);
                setNameError(undefined);
              }}
            />
            <FieldError id="group-name-error">{nameError}</FieldError>
          </Field>
          <Radios
            legend={t("permissions.members")}
            options={(["people", "teachers", "gradeTeachers"] as const).map((k) => ({
              value: k,
              label: t(`permissions.members_${k}`),
            }))}
            chosen={kind}
            onChange={(k) => {
              setKind(k);
              setMissing(undefined);
            }}
          />
          {kind === "people" ? (
            <Choices
              legend={t("permissions.people")}
              // Someone who only manages roles can't put themselves in a group.
              options={people
                .filter((p) => mayChangeAccessOf(me.person, p.id))
                .map((p) => ({
                  value: p.id,
                  label: personName(p),
                  ...(p.title && { detail: p.title }),
                }))}
              chosen={personIds}
              onChange={setPersonIds}
            />
          ) : (
            <p className="text-muted-foreground">{t("permissions.fillsItself")}</p>
          )}
          {kind === "gradeTeachers" && (
            <GradeChoices
              sections={school.sections}
              chosen={gradeLevels}
              onChange={(next) => {
                setGradeLevels(next);
                setMissing(undefined);
              }}
            />
          )}
          <FieldSet>
            <FieldLegend variant="label">{t("permissions.groupRoles")}</FieldLegend>
            {roles.map((role) => {
              const draft = scopes[role.id];
              const label = text.roleName(role);
              return (
                <div key={role.id} className="flex flex-col gap-3">
                  <label className="flex min-h-6 items-start gap-3">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0 accent-primary"
                      checked={!!draft}
                      onChange={(e) => {
                        const { [role.id]: _, ...rest } = scopes;
                        setScopes(e.target.checked ? { ...rest, [role.id]: draftOf() } : rest);
                        setMissing(undefined);
                      }}
                    />
                    <bdi>{label}</bdi>
                  </label>
                  {draft && (
                    <div className="flex flex-col gap-3 border-s ps-4 ms-2">
                      <ScopePicker
                        legend={t("permissions.whereRole", { role: label })}
                        draft={draft}
                        sections={school.sections}
                        onChange={(next) => {
                          setScopes({ ...scopes, [role.id]: next });
                          setMissing(undefined);
                        }}
                      />
                    </div>
                  )}
                </div>
              );
            })}
          </FieldSet>
          {missing && <ErrorText>{missing}</ErrorText>}
          {(save.isError || remove.isError) && <ErrorText>{t("permissions.saveFailed")}</ErrorText>}
          <DialogFooter>
            {group && (
              <Button
                type="button"
                variant="destructive"
                className="sm:me-auto"
                disabled={remove.isPending}
                onClick={() =>
                  remove.mutate(
                    { groupId: group.id },
                    {
                      onSuccess: () => {
                        toast.add({ title: t("permissions.roleDeleted", { role: group.name }) });
                        onClose();
                      },
                    },
                  )
                }
              >
                {t("permissions.deleteGroup")}
              </Button>
            )}
            <Button type="button" variant="outline" onClick={onClose}>
              {t("permissions.cancel")}
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {t("permissions.saveRole")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

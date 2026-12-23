import { changedVersion, errorKind } from "@school-os/contract";
import {
  CategoriesField,
  categoriesProblem,
  categoriesToSave,
  draftCategories,
} from "@school-os/module-gradebook";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@school-os/ui/components/button";
import { ListSkeleton } from "@school-os/ui/components/list-skeleton";
import { PageSection } from "@school-os/ui/components/page";
import { QueryError } from "@school-os/ui/components/query-error";
import { SaveProblem } from "@school-os/ui/components/save-problem";
import { toast } from "@school-os/ui/components/toast";
import {
  useSetStandardCategories,
  useSetTeachersChangeCategories,
  useStandardCategories,
} from "../hooks.ts";
import { CheckSetting } from "./check-setting.tsx";

const focus = (el: HTMLElement | null) => el?.focus();

/** The categories new classes start with, and whether teachers may change their own classes' (issue 861). */
export function CategorySection() {
  const { t } = useTranslation();
  const standard = useStandardCategories();
  const allow = useSetTeachersChangeCategories();
  // Loading someone else's version starts the form again from it.
  const [round, setRound] = useState(0);
  return (
    <PageSection title={t("schoolSettings.categories.title")}>
      {standard.data ? (
        <div className="flex flex-col gap-6">
          <CheckSetting
            label={t("schoolSettings.categories.teachers")}
            help={t("schoolSettings.categories.teachersHelp")}
            checked={standard.data.teachersMayChange}
            disabled={allow.isPending}
            onChange={(on) =>
              allow.mutate(
                { on },
                {
                  onSuccess: () => toast.success(t("schoolSettings.saved")),
                  onError: () => toast.error(t("schoolSettings.failed")),
                },
              )
            }
          />
          <div key={round} tabIndex={-1} ref={round ? focus : undefined} className="outline-none">
            <StandardList
              opened={standard.data}
              theirs={{
                load: () =>
                  void standard.refetch().then((now) => now.isSuccess && setRound((n) => n + 1)),
                pending: standard.isRefetching,
                failed: standard.isRefetchError,
              }}
            />
          </div>
        </div>
      ) : standard.isError ? (
        <QueryError kind={errorKind(standard.error)} onRetry={standard.refetch} />
      ) : (
        <ListSkeleton rows={3} />
      )}
    </PageSection>
  );
}

function StandardList({
  opened,
  theirs,
}: {
  opened: { categories: { name: string; weight: number }[]; version: string };
  theirs: { load: () => void; pending: boolean; failed: boolean };
}) {
  const { t } = useTranslation();
  // Kept from when the form opened, so a refresh doesn't pass someone else's change off as seen.
  const [version, setVersion] = useState(opened.version);
  const [categories, setCategories] = useState(() => draftCategories(opened.categories));
  const save = useSetStandardCategories();
  const changed = changedVersion(save.error);
  const send = (over: string) => {
    if (save.isPending || theirs.pending || categoriesProblem(categories)) return;
    save.mutate(
      {
        categories: categoriesToSave(categories).map(({ name, weight }) => ({ name, weight })),
        version: over,
      },
      {
        onSuccess: (saved) => {
          setVersion(saved.version);
          toast.success(t("schoolSettings.saved"));
        },
      },
    );
  };
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        send(version);
      }}
      className="flex flex-col gap-4"
    >
      <div inert={theirs.pending}>
        <CategoriesField
          value={categories}
          onChange={setCategories}
          help={t("schoolSettings.categories.help")}
        />
      </div>
      {save.isError && (
        <SaveProblem
          kind={errorKind(save.error)}
          refused={t("schoolSettings.failed")}
          theirs={theirs}
          onSaveMine={() => changed !== undefined && send(changed)}
        />
      )}
      <Button
        type="submit"
        className="self-start"
        disabled={save.isPending || changed !== undefined}
      >
        {t("schoolSettings.categories.save")}
      </Button>
    </form>
  );
}

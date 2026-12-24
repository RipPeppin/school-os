import { errorKind } from "@school-os/contract";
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
import { Reopenable, SaveProblem, useVersionedSave } from "@school-os/ui/components/save-problem";
import { toast } from "@school-os/ui/components/toast";
import {
  useSetStandardCategories,
  useSetTeachersChangeCategories,
  useStandardCategories,
} from "../hooks.ts";
import { CheckSetting } from "./check-setting.tsx";

/** The categories new classes start with, and whether teachers may change their own classes' (issue 861). */
export function CategorySection() {
  const { t } = useTranslation();
  const standard = useStandardCategories();
  const allow = useSetTeachersChangeCategories();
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
          <Reopenable current={standard.data}>
            {(opened, reopen) => (
              <StandardList
                opened={opened}
                load={async () => (await standard.refetch({ throwOnError: true })).data ?? null}
                reopen={reopen}
              />
            )}
          </Reopenable>
        </div>
      ) : standard.isError ? (
        <QueryError kind={errorKind(standard.error)} onRetry={standard.refetch} />
      ) : (
        <ListSkeleton rows={3} />
      )}
    </PageSection>
  );
}

type Standard = NonNullable<ReturnType<typeof useStandardCategories>["data"]>;

function StandardList({
  opened,
  load,
  reopen,
}: {
  opened: Standard;
  load: () => Promise<Standard | null>;
  reopen: (theirs: Standard) => void;
}) {
  const { t } = useTranslation();
  const [categories, setCategories] = useState(() => draftCategories(opened.categories));
  const save = useSetStandardCategories();
  const versioned = useVersionedSave({
    opened: opened.version,
    error: save.error,
    saving: save.isPending,
    load,
    reopen,
    send: (version = opened.version) => {
      if (categoriesProblem(categories)) return;
      save.mutate(
        {
          categories: categoriesToSave(categories).map(({ name, weight }) => ({ name, weight })),
          version,
        },
        {
          onSuccess: (saved) => {
            versioned.saved(saved.version);
            toast.success(t("schoolSettings.saved"));
          },
        },
      );
    },
  });
  return (
    <form
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        versioned.save();
      }}
      className="flex flex-col gap-4"
    >
      <div inert={versioned.loading}>
        <CategoriesField
          value={categories}
          onChange={setCategories}
          help={t("schoolSettings.categories.help")}
        />
      </div>
      <SaveProblem of={versioned} refused={t("schoolSettings.failed")} />
      <Button type="submit" className="self-start" disabled={save.isPending || versioned.blocked}>
        {t("schoolSettings.categories.save")}
      </Button>
    </form>
  );
}

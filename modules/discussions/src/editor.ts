import { useTranslation } from "react-i18next";
import type { RichText } from "@school-os/contract";
import type { RichTextLabels } from "@school-os/ui/components/rich-text-editor";

export const EMPTY: RichText = { type: "doc" };

/** The rich text editor's toolbar labels in the active language. */
export function useEditorLabels(): RichTextLabels {
  const { t } = useTranslation();
  return {
    toolbar: t("editor.toolbar"),
    heading: t("editor.heading"),
    subheading: t("editor.subheading"),
    bold: t("editor.bold"),
    italic: t("editor.italic"),
    underline: t("editor.underline"),
    bulletList: t("editor.bulletList"),
    orderedList: t("editor.orderedList"),
    quote: t("editor.quote"),
    link: t("editor.link"),
    linkPrompt: t("editor.linkPrompt"),
    image: t("editor.image"),
    attach: t("editor.attach"),
  };
}

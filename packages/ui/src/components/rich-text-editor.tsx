"use client";

import FileHandler from "@tiptap/extension-file-handler";
import Image from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extensions";
import { Markdown } from "@tiptap/markdown";
import {
  EditorContent,
  useEditor,
  useEditorState,
  type Editor,
  type JSONContent,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import {
  BoldIcon,
  Heading2Icon,
  Heading3Icon,
  ImageIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  PaperclipIcon,
  QuoteIcon,
  UnderlineIcon,
} from "lucide-react";
import { useRef } from "react";
import { Button } from "@school-os/ui/components/button";
import { Toggle } from "@school-os/ui/components/toggle";
import { cn } from "@school-os/ui/lib/utils";

/** An editor document (Tiptap JSON). Matches `RichText` in the contract. */
export type RichDoc = { type: "doc"; content?: unknown[] | undefined };

/** Translated labels; the editor itself holds no strings. */
export type RichTextLabels = {
  toolbar: string;
  heading: string;
  subheading: string;
  bold: string;
  italic: string;
  underline: string;
  bulletList: string;
  orderedList: string;
  quote: string;
  link: string;
  linkPrompt: string;
  image: string;
  attach: string;
};

// shadcn Typeset (styles/typeset.css) styles the text, so a saved post looks as it did while written.
const contentClass = cn(
  "typeset typeset-post",
  "[&_img]:max-h-96 [&_img]:rounded-md",
  "[&_img.ProseMirror-selectednode]:ring-2 [&_img.ProseMirror-selectednode]:ring-ring",
);

const placeholderClass =
  "[&_.is-editor-empty:first-child]:before:pointer-events-none [&_.is-editor-empty:first-child]:before:float-start [&_.is-editor-empty:first-child]:before:h-0 [&_.is-editor-empty:first-child]:before:text-muted-foreground [&_.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]";

// Headings start at level 2: the page already has its own h1.
const kit = (editable: boolean) =>
  StarterKit.configure({
    heading: { levels: [2, 3] },
    link: { openOnClick: !editable, autolink: true, defaultProtocol: "https" },
  });

// shortcut: images are stored inline as data URLs; upload them to file storage once the real server exists.
function insertImages(editor: Editor, files: File[], pos?: number) {
  for (const file of files) {
    const reader = new FileReader();
    reader.onload = () =>
      editor
        .chain()
        .focus()
        .insertContentAt(pos ?? editor.state.selection.to, {
          type: "image",
          attrs: { src: String(reader.result), alt: file.name },
        })
        .run();
    reader.readAsDataURL(file);
  }
}

const isImage = (f: File) => f.type.startsWith("image/");

// Plain text that reads as Markdown: a heading, list, quote, bold, link or code mark.
const looksLikeMarkdown = (text: string) =>
  /^(#{1,6} |[-*+] |\d+\. |> |```)|\*\*\S|\[[^\]]+\]\([^)]+\)|`[^`]+`/m.test(text);

type RichTextEditorProps = {
  defaultValue?: RichDoc;
  onChange?: (doc: RichDoc) => void;
  labels: RichTextLabels;
  placeholder?: string;
  /** Non-image files picked, dropped or pasted. Without it the paperclip is hidden. */
  onAttach?: (files: File[]) => void;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  "aria-invalid"?: boolean;
  className?: string;
};

/** Formatted text with bold, lists, links and images. Arabic and English lines each take their own direction. */
export function RichTextEditor({
  defaultValue,
  onChange,
  labels,
  placeholder,
  onAttach,
  className,
  ...aria
}: RichTextEditorProps) {
  const imageInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const attach = useRef(onAttach);
  attach.current = onAttach;

  const route = (editor: Editor, files: File[], pos?: number) => {
    insertImages(editor, files.filter(isImage), pos);
    const others = files.filter((f) => !isImage(f));
    if (others.length) attach.current?.(others);
  };

  const editorRef = useRef<Editor | null>(null);
  const editor = useEditor({
    extensions: [
      kit(true),
      Markdown,
      Image.configure({ allowBase64: true }),
      Placeholder.configure({ placeholder: placeholder ?? "" }),
      FileHandler.configure({
        onDrop: (editor, files, pos) => route(editor, files, pos),
        onPaste: (editor, files) => route(editor, files),
      }),
    ],
    content: (defaultValue as JSONContent | undefined) ?? null,
    textDirection: "auto",
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        ...(aria["aria-labelledby"] && { "aria-labelledby": aria["aria-labelledby"] }),
        ...(aria["aria-describedby"] && { "aria-describedby": aria["aria-describedby"] }),
        ...(aria["aria-invalid"] && { "aria-invalid": "true" }),
        class: "min-h-32 px-3 py-2 outline-none",
      },
      // Markdown pasted as plain text (from notes, chat or an AI tool) turns into formatting.
      handlePaste: (_view, event) => {
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (event.clipboardData?.getData("text/html") || !looksLikeMarkdown(text)) return false;
        // "# Title" becomes a level-2 heading, the biggest a post may use.
        const md = text.replace(/^# /gm, "## ");
        editorRef.current?.commands.insertContent(md, { contentType: "markdown" });
        return true;
      },
    },
    onUpdate: ({ editor }) => onChange?.(editor.getJSON() as RichDoc),
  });

  editorRef.current = editor;

  const state = useEditorState({
    editor,
    selector: ({ editor }) => ({
      heading: editor.isActive("heading", { level: 2 }),
      subheading: editor.isActive("heading", { level: 3 }),
      bold: editor.isActive("bold"),
      italic: editor.isActive("italic"),
      underline: editor.isActive("underline"),
      bulletList: editor.isActive("bulletList"),
      orderedList: editor.isActive("orderedList"),
      quote: editor.isActive("blockquote"),
      link: editor.isActive("link"),
    }),
  });

  const run = (fn: (c: ReturnType<Editor["chain"]>) => ReturnType<Editor["chain"]>) =>
    fn(editor.chain().focus()).run();

  // shortcut: the browser's prompt asks for the address; swap for a popover if teachers find it clumsy.
  const editLink = () => {
    const url = window.prompt(
      labels.linkPrompt,
      editor.getAttributes("link")["href"] ?? "https://",
    );
    if (url === null) return;
    run((c) =>
      url.trim() === ""
        ? c.extendMarkRange("link").unsetLink()
        : c.extendMarkRange("link").setLink({ href: url.trim() }),
    );
  };

  const marks = [
    { key: "heading", icon: Heading2Icon, toggle: () => run((c) => c.toggleHeading({ level: 2 })) },
    {
      key: "subheading",
      icon: Heading3Icon,
      toggle: () => run((c) => c.toggleHeading({ level: 3 })),
    },
    { key: "bold", icon: BoldIcon, toggle: () => run((c) => c.toggleBold()) },
    { key: "italic", icon: ItalicIcon, toggle: () => run((c) => c.toggleItalic()) },
    { key: "underline", icon: UnderlineIcon, toggle: () => run((c) => c.toggleUnderline()) },
    { key: "bulletList", icon: ListIcon, toggle: () => run((c) => c.toggleBulletList()) },
    { key: "orderedList", icon: ListOrderedIcon, toggle: () => run((c) => c.toggleOrderedList()) },
    { key: "quote", icon: QuoteIcon, toggle: () => run((c) => c.toggleBlockquote()) },
    { key: "link", icon: LinkIcon, toggle: editLink },
  ] as const;

  const pick = (input: HTMLInputElement) => {
    route(editor, [...(input.files ?? [])]);
    input.value = "";
  };

  return (
    <div
      className={cn(
        "rounded-lg border border-input bg-background text-foreground transition-shadow focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 has-[[aria-invalid=true]]:border-destructive",
        className,
      )}
    >
      <div
        role="toolbar"
        aria-label={labels.toolbar}
        className="flex flex-wrap items-center gap-0.5 border-b p-1"
      >
        {marks.map(({ key, icon: Icon, toggle }) => (
          <Toggle
            key={key}
            size="sm"
            aria-label={labels[key]}
            title={labels[key]}
            pressed={state[key]}
            onPressedChange={toggle}
          >
            <Icon aria-hidden />
          </Toggle>
        ))}
        <span aria-hidden className="mx-1 h-5 w-px bg-border" />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={labels.image}
          title={labels.image}
          onClick={() => imageInput.current?.click()}
        >
          <ImageIcon aria-hidden />
        </Button>
        {onAttach && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={labels.attach}
            title={labels.attach}
            onClick={() => fileInput.current?.click()}
          >
            <PaperclipIcon aria-hidden />
          </Button>
        )}
        <input
          ref={imageInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => pick(e.currentTarget)}
        />
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => pick(e.currentTarget)}
        />
      </div>
      <EditorContent editor={editor} className={cn(contentClass, placeholderClass)} />
    </div>
  );
}

/** A saved post, drawn through the same schema as the editor, so nothing outside it renders. */
export function RichTextView({ value, className }: { value: RichDoc; className?: string }) {
  const editor = useEditor(
    {
      editable: false,
      extensions: [kit(false), Image.configure({ allowBase64: true })],
      content: value as JSONContent,
      textDirection: "auto",
    },
    [value],
  );
  return <EditorContent editor={editor} className={cn(contentClass, className)} />;
}

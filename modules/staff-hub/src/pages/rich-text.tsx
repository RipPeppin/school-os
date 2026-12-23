import { memo, type ReactNode } from "react";
import { hubPlain, lexStaff, displayToken, type Token } from "@school-os/contract/staff-text";
import { Link } from "@tanstack/react-router";
import { useText } from "./parts.tsx";

const linkClass = "font-medium text-primary underline underline-offset-2";
const local =
  /(\/staff-hub\?(?:topic|message|channel)=[\w%-]+|\/classes\/[\w%-]+|\+\+[^+\n]+\+\+)/gu;
/** Keep development sign-in, return URLs and other unrelated query parameters out of shared links. */
export function schoolLink(value: string) {
  const url = URL.parse(value, window.location.origin);
  if (!url || url.origin !== window.location.origin || url.username || url.password) return null;
  if (/^\/classes\/[\w-]+$/u.test(url.pathname)) return url.pathname;
  if (url.pathname !== "/staff-hub") return null;
  for (const key of ["message", "topic", "channel"]) {
    const id = url.searchParams.get(key);
    if (id && /^[\w:-]{1,240}$/u.test(id))
      return "/staff-hub?" + key + "=" + encodeURIComponent(id);
  }
  return null;
}

function highlighter(body: string, passage: string | undefined) {
  const source = passage ? hubPlain(body) : "";
  const start = passage ? source.indexOf(passage) : -1;
  let cursor = 0;
  const highlight = (value: string) => {
    if (!passage || start < 0 || !value) return value;
    const left = source.indexOf(value, cursor);
    if (left < 0) return value;
    cursor = left + value.length;
    const i = Math.max(0, start - left);
    const j = Math.min(value.length, start + passage.length - left);
    if (i >= j) return value;
    return (
      <>
        {value.slice(0, i)}
        <mark className="rounded-sm bg-primary px-0.5 text-primary-foreground">
          {value.slice(i, j)}
        </mark>
        {value.slice(j)}
      </>
    );
  };
  return highlight;
}

/** Only a small set of formatting tokens becomes React elements. No HTML, embedded remote
 * images, executable URLs or background link fetches, even for pasted Markdown. */
export const RichText = memo(function RichText({
  body,
  passage,
}: {
  body: string;
  passage?: string | undefined;
}) {
  const t = useText();
  const highlight = highlighter(body, passage);
  const plain = (value: string): ReactNode =>
    !value.includes("/") && !value.includes("++")
      ? highlight(value)
      : value.split(local).map((part, i) => {
          if (i % 2 === 0) return <span key={i}>{highlight(part)}</span>;
          if (part.startsWith("++")) return <u key={i}>{highlight(part.slice(2, -2))}</u>;
          if (part.startsWith("/classes/"))
            return (
              <a key={i} href={part} className={linkClass}>
                {t("goClass")}
              </a>
            );
          const search = new URLSearchParams(part.split("?")[1]);
          return (
            <Link
              key={i}
              className={linkClass}
              to="/staff-hub"
              search={{
                topic: search.get("topic") ?? undefined,
                message: search.get("message") ?? undefined,
                channel: search.get("channel") ?? undefined,
              }}
            >
              {search.has("message")
                ? t("openMessage")
                : search.has("channel")
                  ? t("viewChannel")
                  : t("threadLink")}
            </Link>
          );
        });
  const tokens = (list: Token[], depth = 0): ReactNode =>
    list.map((token, i) => {
      if (depth > 10 || !displayToken(token)) return token.raw;
      const children = (parts: Token[]) => tokens(parts, depth + 1);
      const { raw } = token;
      switch (token.type) {
        case "text":
          return token.tokens ? children(token.tokens) : plain(token.text);
        case "escape":
          return token.text;
        case "paragraph":
          return (
            <p key={i} dir="auto" className="whitespace-pre-wrap">
              {children(token.tokens)}
            </p>
          );
        case "strong":
          return <strong key={i}>{children(token.tokens)}</strong>;
        case "em":
          return <em key={i}>{children(token.tokens)}</em>;
        case "del":
          return <del key={i}>{children(token.tokens)}</del>;
        case "br":
          return <br key={i} />;
        case "space":
          return null;
        case "code":
          return (
            <pre
              key={i}
              dir="ltr"
              className="max-w-full overflow-auto rounded-md bg-foreground/5 p-3 text-sm"
            >
              <code>{highlight(token.text)}</code>
            </pre>
          );
        case "codespan":
          return (
            <code key={i} dir="auto" className="rounded-sm bg-foreground/5 px-1 text-sm">
              {highlight(token.text)}
            </code>
          );
        case "blockquote":
          return (
            <blockquote
              key={i}
              className="border-s-2 border-muted-foreground ps-3 text-muted-foreground"
            >
              {children(token.tokens)}
            </blockquote>
          );
        case "list":
          return token.ordered ? (
            <ol key={i} className="list-decimal ps-5" start={token.start || 1}>
              {children(token.items)}
            </ol>
          ) : (
            <ul key={i} className="list-disc ps-5">
              {children(token.items)}
            </ul>
          );
        case "list_item":
          return <li key={i}>{children(token.tokens)}</li>;
        case "link": {
          const url = URL.parse(token.href, window.location.origin);
          if (
            !url ||
            !(url.protocol === "https:" || url.protocol === "http:") ||
            url.username ||
            url.password
          )
            return token.raw;
          const external = url.origin !== window.location.origin;
          const href = external ? url.href : schoolLink(url.href);
          if (!href) return token.raw;
          const card = !external && token.title === "card";
          return (
            <a
              key={i}
              className={
                card
                  ? "my-1 block rounded-lg border px-3 py-2 font-medium text-primary hover:bg-foreground/5"
                  : linkClass
              }
              target={external ? "_blank" : undefined}
              rel="noopener noreferrer"
              href={href}
            >
              <bdi>
                {highlight(
                  !external && token.text === url.href
                    ? new URL(href, location.origin).href
                    : token.text,
                )}
              </bdi>
              {external && !token.text.includes(url.hostname) && (
                <span className="ms-1 text-xs text-muted-foreground">({url.hostname})</span>
              )}
            </a>
          );
        }
        case "checkbox":
        case "def":
        case "heading":
        case "hr":
        case "html":
        case "image":
        case "table":
          return raw;
        default:
          return raw;
      }
    });
  // Most messages are plain one-line notes. Keep the common path cheap.
  const list = lexStaff(body);
  return list ? (
    <div
      dir="auto"
      className="max-w-[72ch] space-y-2 text-[0.9375rem] leading-relaxed wrap-anywhere"
    >
      {tokens(list)}
    </div>
  ) : (
    <p
      dir="auto"
      className="max-w-[72ch] text-[0.9375rem] leading-relaxed whitespace-pre-wrap wrap-anywhere"
    >
      {plain(body)}
    </p>
  );
});

/** A clearly marked stand-in for a screen that a later module will provide. */
export function Placeholder({ title, purpose }: { title: string; purpose: string }) {
  return (
    <section aria-labelledby="placeholder" className="flex max-w-prose flex-col gap-2">
      <h1 id="placeholder" className="text-2xl font-semibold">
        {title}
      </h1>
      <p className="text-muted-foreground">{purpose}</p>
      <p className="w-fit rounded-md bg-muted px-2 py-1 text-sm text-muted-foreground">
        Not built yet. This page is a placeholder.
      </p>
    </section>
  );
}

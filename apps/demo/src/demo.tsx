import "@school-os/ui/globals.css";
import { MessageCircleIcon, RotateCcwIcon } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, buttonVariants } from "@school-os/ui/components/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@school-os/ui/components/dialog";
import { MeadowLoader } from "@school-os/ui/components/meadow";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@school-os/ui/components/select";
import { FRAME_PARAM, type Host, ROLES, storedViewer, VIEWER_KEY } from "./host.ts";
import { strings } from "./strings.ts";

// The website (apps/site/src/data/site.ts), until the product has a name and a domain (#13).
const SITE = "https://school-os-site.ayoub-abedrabbo.workers.dev";

/** The app's address for one person: their home, or wherever the visitor's own address points. */
function frameAddress(path: string, viewer: string | undefined) {
  const url = new URL(path, location.origin);
  if (viewer) url.searchParams.set("as", viewer);
  url.searchParams.set(FRAME_PARAM, "");
  return `${url.pathname}${url.search}`;
}

/** A link names the person (?as=), a returning visitor keeps theirs, and everyone else starts as the teacher. */
const firstAddress = () => {
  const asked = new URLSearchParams(location.search).has("as");
  return frameAddress(
    `${location.pathname}${location.search}`,
    asked || storedViewer() ? undefined : ROLES[0].id,
  );
};

const storedLanguage = () => (localStorage.getItem("language") === "ar" ? "ar" : "en");

export function Demo({ host }: { host: Host }) {
  const stage = useSyncExternalStore(host.subscribe, host.stage);
  const [language, setLanguage] = useState(storedLanguage);
  const [viewer, setViewer] = useState(storedViewer);
  const [address, setAddress] = useState(firstAddress);
  const [uploadRefused, setUploadRefused] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const t = strings(language);

  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === "ar" ? "rtl" : "ltr";
  }, [language]);

  // The app picked another person or language: its page writes them down, which tells this one.
  useEffect(() => {
    const read = () => {
      setViewer(storedViewer());
      setLanguage(storedLanguage());
    };
    addEventListener("storage", read);
    return () => removeEventListener("storage", read);
  }, []);

  useEffect(() => {
    host.listen({
      uploadRefused: () => setUploadRefused(true),
      moved: () => {
        const inside = frame.current?.contentWindow;
        if (!inside) return;
        // So a refresh, a bookmark or a copied link opens the same screen.
        history.replaceState(null, "", `${inside.location.pathname}${inside.location.search}`);
      },
    });
  }, [host]);

  const person = ROLES.find((r) => r.id === viewer);
  return (
    <div className="flex h-dvh flex-col bg-background text-foreground">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-muted px-3 py-1.5 text-sm large-text:gap-x-1 large-text:px-2">
        <p className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
          {/* Large text keeps what says this isn't a real school; the app shows the day itself. */}
          <strong className="font-semibold">{t.demo}</strong>
          <span className="large-text:hidden"> · {t.day}</span> · {t.nothingSent}
          {t.draft && <span className="large-text:hidden"> · {t.draft}</span>}
        </p>
        <Select
          items={ROLES.map(({ id, role }) => ({ value: id, label: t.roles[role] }))}
          value={person?.id ?? null}
          onValueChange={(id) => {
            if (!id) return;
            localStorage.setItem(VIEWER_KEY, id);
            setViewer(id);
            // The app itself signs in as this person when it opens.
            const next = frameAddress("/", id);
            if (next === address) frame.current?.contentWindow?.location.replace(next);
            else setAddress(next);
          }}
        >
          <SelectTrigger
            size="sm"
            aria-label={t.viewAs}
            className="bg-background large-text:min-w-0 large-text:flex-1 large-text:gap-1 large-text:px-2"
          >
            <SelectValue placeholder={t.someoneElse} />
          </SelectTrigger>
          <SelectContent>
            {ROLES.map(({ id, role }) => (
              <SelectItem key={id} value={id}>
                {t.roles[role]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Dialog>
          <DialogTrigger
            // Nothing can be deleted safely while the school is still opening.
            disabled={stage.kind === "loading"}
            render={<Button variant="ghost" size="sm" className="large-text:px-1" />}
          >
            <RotateCcwIcon aria-hidden />
            <span className="large-text:sr-only">{t.startOver}</span>
          </DialogTrigger>
          <DialogContent showCloseButton={false}>
            <DialogHeader>
              <DialogTitle>{t.startOverTitle}</DialogTitle>
              <DialogDescription>{t.startOverBody}</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose render={<Button variant="outline" />}>{t.cancel}</DialogClose>
              <Button onClick={host.startOver}>{t.startOver}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <a
          href={`${SITE}/#contact`}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({
            variant: "ghost",
            size: "sm",
            className: "large-text:px-1",
          })}
        >
          <MessageCircleIcon aria-hidden />
          <span className="large-text:sr-only">{t.contact}</span>
        </a>
        <output className="basis-full empty:hidden">
          {uploadRefused && (
            <>
              {t.uploadsOff}{" "}
              <Button variant="link" size="sm" onClick={() => setUploadRefused(false)}>
                {t.dismiss}
              </Button>
            </>
          )}
        </output>
      </header>
      {stage.kind === "ready" ? (
        // oxlint-disable-next-line react/iframe-missing-sandbox -- our own app on our own origin, which it needs
        <iframe
          ref={frame}
          src={address}
          title={t.frame}
          allow="clipboard-write; microphone"
          className="min-h-0 flex-1"
        />
      ) : (
        <main className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
          {stage.kind === "loading" ? (
            <>
              <MeadowLoader label={t.loading} />
              <h1 className="text-xl font-semibold">{t.loading}</h1>
              <progress
                aria-label={t.loading}
                max={100}
                value={stage.percent}
                className="h-2 w-56 accent-primary"
              />
              <p className="max-w-sm text-muted-foreground">{t.loadingBody}</p>
            </>
          ) : (
            <>
              <h1 className="text-xl font-semibold">{t.failed}</h1>
              <p className="max-w-sm text-muted-foreground">{t.failedBody}</p>
              <div className="flex flex-wrap justify-center gap-2">
                <Button onClick={() => location.reload()}>{t.tryAgain}</Button>
                <a href={`${SITE}/#roles`} className={buttonVariants({ variant: "outline" })}>
                  {t.seeScreens}
                </a>
              </div>
            </>
          )}
        </main>
      )}
    </div>
  );
}

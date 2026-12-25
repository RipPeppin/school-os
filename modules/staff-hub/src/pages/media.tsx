import { useEffect, useMemo, useRef, useState } from "react";
import {
  CameraIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FileDownIcon,
  MicIcon,
  PaperclipIcon,
  SquareIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react";
import { swipe, type TouchStart } from "../swipe.ts";
import type { HubFile } from "@school-os/contract";
import { Button } from "@school-os/ui/components/button";
import { ErrorText } from "@school-os/ui/components/error-text";
import { Input } from "@school-os/ui/components/input";
import { useUploads } from "../hooks.ts";
import { Choice, Modal, useText } from "./parts.tsx";

const allowed =
  "image/png,image/jpeg,image/webp,application/pdf,text/csv,text/plain,audio/webm,audio/mp4,audio/ogg,audio/wav,video/mp4,video/webm";
const sizeLimit = 10 * 1024 * 1024;
type Transfer = { file: File; abort: AbortController; failed: boolean };

/** Pending bytes stay in memory only. Successful uploads become private keys in this draft. */
export function useTransfers(
  files: HubFile[],
  update: (fn: (current: HubFile[]) => HubFile[]) => void,
) {
  const store = useUploads();
  const [pending, setPending] = useState<Transfer[]>([]);
  const [invalid, refuse] = useState(false);
  const active = useRef(new Set<AbortController>());
  useEffect(() => {
    const all = active.current;
    return () => all.forEach((controller) => controller.abort());
  }, []);
  const remove = (item: Transfer) => {
    item.abort.abort();
    setPending((items) => items.filter((i) => i !== item));
  };
  const upload = async (file: File) => {
    const abort = new AbortController();
    active.current.add(abort);
    const item = { file, abort, failed: false };
    setPending((items) => [...items, item]);
    try {
      const result = await store.upload(file, { staffHub: true, signal: abort.signal });
      if (!abort.signal.aborted) {
        update((current) => [
          ...current,
          { key: result.key, name: file.name, type: file.type, caption: "" },
        ]);
        remove(item);
      }
    } catch {
      if (!abort.signal.aborted)
        setPending((items) => items.map((i) => (i === item ? { ...i, failed: true } : i)));
    } finally {
      active.current.delete(abort);
    }
  };
  const attach = (incoming: FileList | File[]) => {
    const selected = Array.from(incoming);
    const bad =
      selected.length + files.length + pending.length > 10 ||
      selected.some(
        (f) =>
          !allowed.split(",").includes(f.type) ||
          f.size > sizeLimit ||
          !f.size ||
          f.name.length > 180 ||
          /[\p{Cc}\p{Bidi_Control}\\/]/u.test(f.name),
      );
    refuse(bad);
    if (!bad) for (const file of selected) void upload(file);
  };
  const t = useText();
  const status = (
    <>
      {invalid && <ErrorText>{t("large")}</ErrorText>}
      {pending.map((item, i) => (
        <div key={i} className="flex items-center gap-2 text-sm">
          {item.failed ? (
            <>
              <ErrorText>{t("uploadFailed", { name: item.file.name })}</ErrorText>
              <Button
                variant="outline"
                onClick={() => {
                  remove(item);
                  void upload(item.file);
                }}
              >
                {t("retry")}
              </Button>
            </>
          ) : (
            <output className="truncate">{t("uploading", { name: item.file.name })}</output>
          )}
          <Button
            size="icon"
            variant="ghost"
            aria-label={t("removeFile", { name: item.file.name })}
            onClick={() => remove(item)}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
      ))}
    </>
  );
  return { attach, status, busy: pending.length > 0 };
}

// Supply the author's caption to the native media controls as well as the visible figure.
// A plain-text cue must not let embedded tags, timing arrows or line breaks start another cue.
function useCaption(text: string) {
  const ref = useRef<HTMLTrackElement>(null);
  useEffect(() => {
    const element = ref.current;
    if (!element || !text.trim()) return undefined;
    const cue = text
      .replace(/\s+/gu, " ")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;");
    const url = URL.createObjectURL(
      new Blob(["WEBVTT\n\n00:00:00.000 --> 99:59:59.999\n", cue, "\n"], { type: "text/vtt" }),
    );
    element.src = url;
    return () => {
      element.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
  }, [text]);
  return ref;
}

type PlayerProps = { url: string; name: string; caption: string };
function VideoPlayer({ url, name, caption }: PlayerProps) {
  const track = useCaption(caption);
  return (
    <video
      controls
      playsInline
      preload="metadata"
      className="max-h-64 max-w-full rounded-lg"
      aria-label={caption || name}
      src={url}
    >
      <track ref={track} kind="captions" label={caption} default={!!caption} />
    </video>
  );
}

function AudioPlayer({ url, name, caption }: PlayerProps) {
  const track = useCaption(caption);
  const t = useText();
  const audio = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState("1");
  const [failed, fail] = useState(false);
  if (failed) return <ErrorText>{t("noFile")}</ErrorText>;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      <audio
        aria-label={caption || name}
        className="h-11 w-56 max-w-full grow"
        controls
        src={url}
        preload="none"
        ref={audio}
        onError={() => fail(true)}
      >
        <track ref={track} kind="captions" label={caption} default={!!caption} />
      </audio>
      <Choice
        label={t("speed")}
        value={speed}
        compact
        options={["0.75", "1", "1.25", "1.5", "2"].map((value) => ({ value, label: value + "×" }))}
        set={(value) => {
          if (audio.current) audio.current.playbackRate = Number(value);
          setSpeed(value);
        }}
      />
    </div>
  );
}

export function Media({
  files,
  change,
}: {
  files: HubFile[];
  change?: (files: HubFile[]) => void;
}) {
  const t = useText();
  const storage = useUploads();
  const [photo, pick] = useState<number | null>(null);
  const [zoom, zoomIn] = useState(false);
  const start = useRef<TouchStart | null>(null);
  const open = (index: number | null) => {
    pick(index);
    zoomIn(false);
    start.current = null;
  };
  const shown = useMemo(
    () => files.map((f) => ({ f, url: storage.url(f.key), image: f.type.startsWith("image/") })),
    [files, storage],
  );
  const pictures = useMemo(() => files.filter((f) => f.type.startsWith("image/")), [files]);
  if (!files.length) return null;
  const current = photo === null ? undefined : pictures[photo];
  return (
    <div className="flex min-w-0 flex-wrap items-start gap-2">
      {shown.map(({ f, url, image }) => {
        return (
          <figure
            key={f.key}
            className={
              image && !change ? "min-w-0 max-w-full" : "flex w-full min-w-0 flex-col gap-1.5"
            }
          >
            {!url ? (
              <ErrorText>{t("noFile")}</ErrorText>
            ) : image ? (
              <Button
                className="h-auto w-fit max-w-full overflow-hidden p-0"
                variant="outline"
                aria-label={t("preview", { name: f.name })}
                onClick={() => open(pictures.indexOf(f))}
              >
                <img
                  alt={f.caption || f.name}
                  src={url}
                  loading="lazy"
                  className={change ? "size-16 object-cover" : "h-40 max-w-full object-contain"}
                />
              </Button>
            ) : f.type.startsWith("audio/") ? (
              <AudioPlayer name={f.name} url={url} caption={f.caption} />
            ) : f.type.startsWith("video/") ? (
              <VideoPlayer name={f.name} url={url} caption={f.caption} />
            ) : (
              <a
                href={url}
                download={f.name}
                className="inline-flex min-h-11 max-w-full items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium underline underline-offset-4 hover:bg-foreground/5"
              >
                <FileDownIcon aria-hidden className="size-4 shrink-0" />
                <bdi className="truncate">{f.name}</bdi>
              </a>
            )}
            {change ? (
              <div className="flex min-w-0 items-center gap-1">
                <Input
                  maxLength={300}
                  value={f.caption}
                  dir="auto"
                  placeholder={t("caption", { name: f.name })}
                  aria-label={t("caption", { name: f.name })}
                  onChange={(e) =>
                    change(
                      files.map((item) => (item === f ? { ...f, caption: e.target.value } : item)),
                    )
                  }
                />
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={t("removeFile", { name: f.name })}
                  onClick={() => change(files.filter((item) => item !== f))}
                >
                  <XIcon aria-hidden />
                </Button>
              </div>
            ) : (
              f.caption && (
                <figcaption dir="auto" className="mt-1 text-sm wrap-anywhere">
                  {f.caption}
                </figcaption>
              )
            )}
          </figure>
        );
      })}
      {current && photo !== null && (
        <Modal title={current.name} close={() => open(null)}>
          <div
            key={current.key}
            className={zoom ? "max-h-[60dvh] overflow-auto" : "[touch-action:pan-y_pinch-zoom]"}
            onPointerDown={(e) => {
              start.current =
                !zoom && e.pointerType === "touch" && e.isPrimary
                  ? { x: e.clientX, y: e.clientY, id: e.pointerId }
                  : null;
            }}
            onPointerCancel={() => {
              start.current = null;
            }}
            onPointerUp={(e) => {
              const direction = swipe(start.current, e);
              start.current = null;
              if (direction && pictures[photo - direction]) open(photo - direction);
            }}
          >
            <img
              draggable={false}
              className={zoom ? "w-[200%] max-w-none" : "max-h-[60dvh] w-full object-contain"}
              src={storage.url(current.key)}
              alt={current.caption || current.name}
            />
          </div>
          <p dir="auto" className="wrap-anywhere">
            {current.caption}
          </p>
          <div className="flex items-center justify-between gap-2">
            <Button
              variant="outline"
              size="icon"
              disabled={photo === 0}
              aria-label={t("previousPhoto")}
              onClick={() => open(photo - 1)}
            >
              <ChevronLeftIcon className="rtl:rotate-180" aria-hidden />
            </Button>
            <Button
              variant="outline"
              size="icon"
              onClick={() => zoomIn(!zoom)}
              aria-label={t(zoom ? "zoomOut" : "zoomIn")}
              title={t(zoom ? "zoomOut" : "zoomIn")}
            >
              {zoom ? <ZoomOutIcon aria-hidden /> : <ZoomInIcon aria-hidden />}
            </Button>
            <a
              className="min-h-11 min-w-0 content-center truncate underline"
              href={storage.url(current.key)}
              download={current.name}
            >
              {t("download", { name: current.name })}
            </a>
            <Button
              variant="outline"
              size="icon"
              disabled={photo === pictures.length - 1}
              aria-label={t("nextPhoto")}
              onClick={() => open(photo + 1)}
            >
              <ChevronRightIcon className="rtl:rotate-180" aria-hidden />
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function FilePicker({
  kind,
  attach,
  named = false,
}: {
  kind: "attach" | "camera" | "pressRecord";
  attach: (files: FileList) => void;
  named?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const t = useText();
  const Icon = kind === "camera" ? CameraIcon : kind === "pressRecord" ? MicIcon : PaperclipIcon;
  return (
    <>
      <input
        hidden
        ref={input}
        type="file"
        multiple={kind === "attach"}
        accept={kind === "camera" ? "image/*" : kind === "pressRecord" ? "audio/*" : allowed}
        capture={kind === "attach" ? undefined : "environment"}
        onChange={(e) => {
          if (e.target.files) attach(e.target.files);
          e.target.value = "";
        }}
      />
      <Button
        variant="ghost"
        size={named ? "sm" : "icon"}
        aria-label={t(kind)}
        title={t(kind)}
        onClick={() => input.current?.click()}
      >
        <Icon aria-hidden data-icon={named ? "inline-start" : undefined} />
        {named && t(kind)}
      </Button>
    </>
  );
}
/** Files and the camera: icons on a computer, with their names in a phone's list of tools. */
export function FileTools({
  attach,
  named,
}: {
  attach: (files: FileList | File[]) => void;
  named: boolean;
}) {
  return (
    <>
      <FilePicker kind="attach" attach={attach} named={named} />
      <FilePicker kind="camera" attach={attach} named={named} />
    </>
  );
}

export function Recorder({
  attach,
  recording,
  setRecording,
}: {
  attach: (files: FileList | File[]) => void;
  recording: boolean;
  setRecording: (on: boolean) => void;
}) {
  const t = useText();
  const session = useRef<MediaRecorder | null>(null);
  const [seconds, tick] = useState(0);
  const [error, fail] = useState(false);
  const [waiting, request] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      const recorder = session.current;
      if (recorder) {
        recorder.onstop = null;
        recorder.stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);
  useEffect(() => {
    if (!recording) return undefined;
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);
  const start = async () => {
    fail(false);
    request(true);
    tick(0);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!active.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mimeType = ["audio/webm", "audio/mp4", "audio/ogg"].find((type) =>
        MediaRecorder.isTypeSupported(type),
      );
      if (!mimeType) throw new Error("No recording format");
      const recorder = new MediaRecorder(stream, { mimeType });
      const chunks: Blob[] = [];
      let size = 0;
      recorder.ondataavailable = (e) => {
        chunks.push(e.data);
        size += e.data.size;
        if (size >= sizeLimit - 64000 && recorder.state === "recording") recorder.stop();
      };
      recorder.onstop = () => {
        recorder.stream.getTracks().forEach((track) => track.stop());
        session.current = null;
        setRecording(false);
        const ext = mimeType === "audio/mp4" ? "m4a" : mimeType === "audio/ogg" ? "ogg" : "webm";
        if (chunks.length)
          attach([new File(chunks, `${t("voice")}-${Date.now()}.${ext}`, { type: mimeType })]);
      };
      recorder.onerror = () => fail(true);
      recorder.start(1000);
      session.current = recorder;
      setRecording(true);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      fail(true);
    } finally {
      request(false);
    }
  };
  if (recording)
    return (
      <>
        <Button variant="destructive" onClick={() => session.current?.stop()}>
          <SquareIcon aria-hidden data-icon="inline-start" />
          {t("stop")}
        </Button>
        <span className="text-xs tabular-nums">{t("recording", { seconds })}</span>
      </>
    );
  return (
    <>
      {typeof MediaRecorder === "undefined" || !navigator.mediaDevices ? (
        <FilePicker kind="pressRecord" attach={attach} />
      ) : (
        <Button
          size="icon"
          variant="ghost"
          title={t("record")}
          aria-label={t("record")}
          disabled={waiting}
          onClick={() => void start()}
        >
          <MicIcon aria-hidden />
        </Button>
      )}
      {error && <ErrorText>{t("micError")}</ErrorText>}
    </>
  );
}

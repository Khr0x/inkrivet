import type { Asset, StudioErrorCode } from "@inkrivet/client/studio";
import { Button } from "@inkrivet/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@inkrivet/ui/components/dialog";
import { Spinner } from "@inkrivet/ui/components/spinner";
import { Upload } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, codeOf, explain } from "./api.ts";
import { ErrorText, Failure } from "./failure.tsx";
import { useImages } from "./images.tsx";
import { useRequest } from "./use-request.ts";

const TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;

interface PickerProps {
  /** The one there is now. */
  value?: string;
  /** To choose several, up to that many. Without it, the first one is enough. */
  room?: number;
  onPick: (ids: string[]) => void;
  onExpired: () => void;
}

interface ImagePickerProps extends PickerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The button that opens it, and gets the focus back. */
  children: ReactNode;
}

/** Pick images from the library, or upload them and use them. Closing it cancels the upload. */
export function ImagePicker({ open, onOpenChange, value, room, onPick, onExpired, children }: ImagePickerProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{children}</DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-2xl">
        <Picker
          value={value}
          room={room}
          onExpired={onExpired}
          onPick={(ids) => {
            onPick(ids);
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/** What is known without sending it: avoids waiting for a long upload for nothing. */
function unfit(files: File[], room: number | undefined) {
  if (files.length > 1 && room === undefined) return "Upload the photos one at a time.";
  if (room !== undefined && files.length > room) {
    return room ? `Only ${room} more ${room === 1 ? "fits" : "fit"}.` : "No more images fit.";
  }
  /** With several, which one is wrong. */
  const the = (file: File) => (files.length > 1 ? `The photo ${file.name}` : "The photo");
  // Without a type, the system does not recognize the file: the server decides by its content.
  if (files.some(({ type }) => type && !TYPES.includes(type))) {
    return "Choose a JPEG, PNG or WebP photo. If it is a HEIC from an iPhone, save it as JPEG first.";
  }
  const large = files.find(({ size }) => size > MAX_BYTES);
  if (large) return `${the(large)} is over 10 MB. Reduce it and try again.`;
}

function Picker({ value, room, onPick, onExpired }: PickerProps) {
  const { remember } = useImages();
  const input = useRef<HTMLInputElement>(null);
  const action = useRef<HTMLButtonElement>(null);
  const [sending, setSending] = useState<{ name: string; cancel: () => void }>();
  const [problem, setProblem] = useState<{ message: string; retry?: File[]; rest?: boolean }>();
  const [dragging, setDragging] = useState(false);
  /** When several are chosen, those so far, in order. */
  const [chosen, setChosen] = useState<string[]>([]);
  const [uploaded, setUploaded] = useState<Asset[]>([]);

  /** One after another: together they would compete for the same connection. */
  async function send(files: File[]) {
    if (!files.length || sending) return;
    const message = unfit(files, room && room - chosen.length);
    if (message) return setProblem({ message });
    const controller = new AbortController();
    setProblem(undefined);
    const ids = [...chosen];
    let done = 0;
    try {
      for (const file of files) {
        const name = files.length > 1 ? `${done + 1} of ${files.length}: ${file.name}` : file.name;
        setSending({ name, cancel: () => controller.abort() });
        const asset = await api.uploadAsset(file, controller.signal);
        remember([asset]);
        done++;
        // The same photo is stored only once.
        if (ids.includes(asset.id)) continue;
        ids.push(asset.id);
        if (!room) continue;
        setChosen([...ids]);
        setUploaded((all) => [asset, ...all.filter(({ id }) => id !== asset.id)]);
      }
      if (!controller.signal.aborted) onPick(ids);
    } catch (error) {
      if (controller.signal.aborted) return;
      const code = codeOf(error);
      if (code === "unauthenticated") onExpired();
      const temporary = code === "network" || code === "unavailable" || code === "unauthenticated";
      const why =
        code === "unauthenticated" ? "The photo was not uploaded because your session expired." : explain(error);
      // One that is wrong would stop the rest again.
      const left = files.slice(temporary ? done : done + 1);
      setProblem({
        message: files.length > 1 ? `${files[done]!.name}: ${why}` : why,
        retry: left.length ? left : undefined,
        rest: !temporary,
      });
    } finally {
      setSending(undefined);
    }
  }

  function toggle(id: string) {
    if (!room) return onPick([id]);
    setChosen((ids) => (ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id].slice(0, room)));
  }

  const cancel = useRef<() => void>(undefined);
  cancel.current = sending?.cancel;
  useEffect(() => () => cancel.current?.(), []);

  // On the whole window: dropping it outside the dialog would open the photo instead of the panel.
  useEffect(() => {
    const files = (event: DragEvent) => event.dataTransfer?.types.includes("Files");
    const over = (event: DragEvent) => {
      if (!files(event)) return;
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => event.relatedTarget === null && setDragging(false);
    const drop = (event: DragEvent) => {
      if (!files(event)) return;
      event.preventDefault();
      setDragging(false);
      void send([...event.dataTransfer!.files]);
    };
    addEventListener("dragover", over);
    addEventListener("dragleave", leave);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragover", over);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", drop);
    };
  });

  return (
    <>
      <DialogHeader>
        <DialogTitle>{room ? "Choose images" : "Choose an image"}</DialogTitle>
        <DialogDescription>
          {room
            ? "Or upload JPEG, PNG or WebP photos of up to 10 MB each"
            : "Or upload a JPEG, PNG or WebP photo of up to 10 MB"}
          <span className="max-md:hidden">; you can also drop {room ? "them" : "it"} here</span>.
        </DialogDescription>
      </DialogHeader>
      <div
        data-dragging={dragging || undefined}
        className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed p-3 text-sm data-dragging:border-primary data-dragging:bg-(--ir-peach)"
      >
        <input
          ref={input}
          type="file"
          accept={TYPES.join()}
          multiple={!!room}
          hidden
          onChange={(event) => {
            const files = [...event.currentTarget.files!];
            // So the same file can be chosen again.
            event.currentTarget.value = "";
            void send(files);
          }}
        />
        {/* Always the same button: if it disappeared, the focus would be lost. */}
        <Button
          ref={action}
          variant={sending ? "outline" : "default"}
          onClick={() => (sending ? sending.cancel() : input.current!.click())}
        >
          {!sending && <Upload />}
          {sending ? "Cancel" : room ? "Upload photos" : "Upload a photo"}
        </Button>
        <p role="status" className="flex min-w-0 flex-1 items-center gap-2">
          {sending && (
            <>
              <Spinner aria-hidden className="shrink-0" />
              <span className="truncate">Uploading {sending.name}…</span>
            </>
          )}
        </p>
        {problem && (
          <div className="flex w-full items-center justify-between gap-3">
            <ErrorText>{problem.message}</ErrorText>
            {problem.retry && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  // This button goes away with the notice.
                  action.current?.focus();
                  void send(problem.retry!);
                }}
              >
                {problem.rest ? "Go on with the rest" : "Try again"}
              </Button>
            )}
          </div>
        )}
      </div>
      <Library chosen={room ? chosen : [value ?? ""]} uploaded={uploaded} onToggle={toggle} onExpired={onExpired} />
      {!!room && (
        <DialogFooter className="sticky -bottom-6 -mb-6 border-t bg-background py-4">
          <Button disabled={!chosen.length || !!sending} onClick={() => onPick(chosen)}>
            {chosen.length ? `Add ${chosen.length} ${chosen.length === 1 ? "image" : "images"}` : "Add"}
          </Button>
        </DialogFooter>
      )}
    </>
  );
}

interface LibraryProps {
  chosen: readonly string[];
  /** Those that arrived after it was opened. */
  uploaded: readonly Asset[];
  onToggle: (id: string) => void;
  onExpired: () => void;
}

/** The images there already are, in parts. Requested when opened: someone else may have uploaded more. */
function Library({ chosen, uploaded, onToggle, onExpired }: LibraryProps) {
  const { remember } = useImages();
  const [assets, setAssets] = useState<Asset[]>();
  const [more, setMore] = useState<string | null>(null);
  const { busy, problem, setProblem, run } = useRequest(onExpired);
  const list = useRef<HTMLUListElement>(null);

  const load = (before?: string) =>
    run(async () => {
      const { assets: older, next } = await api.assets(before);
      remember(older);
      // The button disappears with the last part: the focus moves to what just arrived.
      const focused = before && !next && document.activeElement?.hasAttribute("data-more");
      flushSync(() => {
        setAssets((known = []) => [...(before ? known : []), ...older]);
        setMore(next);
      });
      if (focused) list.current?.querySelector<HTMLElement>(`[data-asset="${older[0]?.id}"]`)?.focus();
    }, expired);

  /** Signing in happens in another dialog, coming back to this one: there must be a way to go on. */
  function expired(code?: StudioErrorCode) {
    if (code !== "unauthenticated") return false;
    onExpired();
    setProblem("The library was not loaded because your session expired.");
    return true;
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when opened
  useEffect(() => void load(), []);

  if (!assets) {
    return problem ? (
      <Failure problem={problem} onRetry={() => load()} />
    ) : (
      <Spinner className="m-auto my-10 size-6" aria-label="Loading the library" />
    );
  }
  const all = [...uploaded, ...assets.filter(({ id }) => !uploaded.some((asset) => asset.id === id))];
  if (!all.length) {
    return <p className="text-sm text-muted-foreground">The library has no images yet.</p>;
  }
  return (
    <>
      <ul ref={list} aria-label="Library" className="grid grid-cols-2 gap-3 md:grid-cols-3">
        {all.map((asset) => (
          <li key={asset.id} className="min-w-0">
            <Button
              variant="ghost"
              data-asset={asset.id}
              aria-pressed={chosen.includes(asset.id)}
              className="grid h-auto w-full gap-1.5 p-1.5 text-left font-normal aria-pressed:bg-selected aria-pressed:ring-2 aria-pressed:ring-primary"
              onClick={() => onToggle(asset.id)}
            >
              <img
                src={asset.thumbnailUrl}
                alt=""
                loading="lazy"
                className="aspect-3/2 w-full rounded-sm object-cover"
              />
              <span className="truncate" title={asset.name}>
                {asset.name}
              </span>
            </Button>
          </li>
        ))}
      </ul>
      <ErrorText>{problem}</ErrorText>
      {more && (
        // Not `disabled`: it would lose the focus while the next part arrives.
        <Button data-more variant="outline" aria-disabled={busy} onClick={() => !busy && load(more)}>
          {busy && <Spinner />} Show older
        </Button>
      )}
    </>
  );
}

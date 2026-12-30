import type { Document, Manifest, Release, SessionInfo, StudioErrorCode } from "@inkrivet/client/studio";
import { type Editor, equal } from "@inkrivet/editor";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@inkrivet/ui/components/alert-dialog";
import { Badge } from "@inkrivet/ui/components/badge";
import { Button } from "@inkrivet/ui/components/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@inkrivet/ui/components/select";
import { Spinner } from "@inkrivet/ui/components/spinner";
import { useIsMobile } from "@inkrivet/ui/hooks/use-mobile";
import { cn } from "cn";
import { ArrowLeft } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { useStore } from "zustand";
import { api, codeOf } from "./api.ts";
import { Canvas } from "./canvas.tsx";
import { Changes } from "./changes.tsx";
import { pageName } from "./describe.ts";
import { ErrorText, Failure } from "./failure.tsx";
import { FullDialog } from "./full-dialog.tsx";
import { IconButton } from "./icon-button.tsx";
import type { Device } from "./use-board.ts";
import { useRequest } from "./use-request.ts";

const dates = new Intl.DateTimeFormat("en", { dateStyle: "long", timeStyle: "short" });
const dateOf = ({ publishedAt }: Release) => dates.format(new Date(publishedAt));

interface VersionsProps {
  editor: Editor;
  manifest: Manifest;
  role: SessionInfo["role"];
  /** What visitors see; `undefined` if unknown. */
  published?: Document | null;
  device: Device;
  /** The one being written, if it is not the main one. */
  language?: string;
  /** The page open in the panel. */
  pageId: string;
  onClose: () => void;
  /** With the date of the version, already copied into the draft. */
  onRestored: (date: string) => void;
}

interface HistoryProps extends VersionsProps {
  open: boolean;
  /** Already closed: time to set the focus. */
  onClosed: () => void;
}

/** The published versions of the site: seen as they were and copied into the draft. */
export function History({ open, onClosed, ...props }: HistoryProps) {
  return (
    <FullDialog
      title="Version history"
      description="Every time you publish, the whole site is saved."
      open={open}
      onClose={props.onClose}
      onClosed={onClosed}
      className="h-[calc(100dvh-2rem)] sm:max-w-[calc(100%-2rem)]"
    >
      <Versions {...props} />
    </FullDialog>
  );
}

function Versions({ editor, manifest, role, published, device, language, pageId, onClose, onRestored }: VersionsProps) {
  const isMobile = useIsMobile();
  const [releases, setReleases] = useState<Release[]>();
  const [more, setMore] = useState<number | null>(null);
  const [limit, setLimit] = useState<number | null>(null);
  const [chosen, setChosen] = useState<Release>();
  const [contents, setContents] = useState<Record<number, Document>>({});
  const [openPage, setOpenPage] = useState(pageId);
  const listing = useRequest(expired);
  const reading = useRequest(expired);
  const back = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);

  // On mobile the list and the page do not fit at once.
  const shown = chosen ?? (isMobile ? undefined : releases?.[0]);
  const content = shown && contents[shown.revision];
  const page = content?.pages.find(({ id }) => id === openPage) ?? content?.pages[0];

  function expired() {
    onClose();
    editor.expire();
  }

  const load = (before?: number) =>
    listing.run(async () => {
      const { releases: older, next, limit } = await api.releases(before);
      setReleases((known = []) => [...(before ? known : []), ...older]);
      setMore(next);
      setLimit(limit);
    });
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when opened
  useEffect(() => void load(), []);

  const revision = shown?.revision;
  const read = (revision: number) =>
    reading.run(async () => {
      const document = await api.release(revision);
      setContents((known) => ({ ...known, [revision]: document }));
    });
  // biome-ignore lint/correctness/useExhaustiveDependencies: each version is requested when chosen; if it fails, with "Try again"
  useEffect(() => {
    if (revision && !contents[revision]) void read(revision);
  }, [revision]);

  function choose(release?: Release) {
    const left = chosen;
    flushSync(() => setChosen(release));
    if (!isMobile) return;
    // The part that had the focus is no longer shown.
    if (release) back.current?.focus();
    else list.current?.querySelector<HTMLElement>(`[data-revision="${left?.revision}"]`)?.focus();
  }

  function follow(link: URL) {
    const target = content?.pages.find(({ path }) => path === link.pathname);
    if (link.origin === location.origin && target) setOpenPage(target.id);
    else toast.info("Only links to pages of this version can be followed here.");
  }

  if (!releases) {
    return (
      <div className="grid flex-1 place-content-center justify-items-center gap-3 p-6">
        {listing.busy && <Spinner className="size-6" aria-label="Loading the history" />}
        {listing.problem && <Failure problem={listing.problem} onRetry={() => load()} />}
      </div>
    );
  }
  if (!releases.length) {
    return <p className="m-auto p-6 text-center text-muted-foreground">You have not published the site yet.</p>;
  }
  return (
    <div className="flex min-h-0 flex-1">
      <div
        className={cn(
          "w-full shrink-0 overflow-y-auto border-r bg-sidebar p-2 md:w-72",
          isMobile && chosen && "hidden",
        )}
      >
        <ul ref={list} aria-label="Versions" className="grid gap-1">
          {releases.map((release, index) => (
            <li key={release.revision}>
              <Button
                variant="ghost"
                data-revision={release.revision}
                aria-current={release === shown || undefined}
                className="grid h-auto w-full justify-start gap-1 py-2 text-left font-normal whitespace-normal aria-[current]:bg-selected aria-[current]:shadow-selected"
                onClick={() => choose(release)}
              >
                <span className="font-medium">{dateOf(release)}</span>
                {release.publishedBy && (
                  <span className="text-xs wrap-anywhere text-muted-foreground">{release.publishedBy}</span>
                )}
                {index === 0 && <Badge variant="secondary">Published now</Badge>}
              </Button>
            </li>
          ))}
        </ul>
        <ErrorText className="p-2">{listing.problem}</ErrorText>
        {more && (
          <Button variant="outline" className="mt-2 w-full" disabled={listing.busy} onClick={() => load(more)}>
            {listing.busy && <Spinner />} Show older
          </Button>
        )}
        {limit && (
          <p className="p-2 text-xs text-muted-foreground">
            {limit === 1
              ? "Only the latest version is kept."
              : `The latest ${limit} versions are kept. Publishing deletes the oldest ones.`}
          </p>
        )}
      </div>
      {shown && (
        <section aria-label={`Version from ${dateOf(shown)}`} className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-14 flex-wrap items-center gap-2 border-b bg-card px-3 py-2">
            {isMobile && (
              <IconButton ref={back} label="Back to the list" onClick={() => choose(undefined)}>
                <ArrowLeft />
              </IconButton>
            )}
            {isMobile && <p className="flex-1 text-sm font-medium">{dateOf(shown)}</p>}
            {content && page && content.pages.length > 1 && (
              <Select value={page.id} onValueChange={setOpenPage}>
                <SelectTrigger aria-label="Page" className="max-w-60 max-md:w-full max-md:max-w-none">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {content.pages.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {pageName(content, item, manifest)}
                      {item.hidden && " (draft)"}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            {content && (
              <Restore
                key={shown.revision}
                editor={editor}
                manifest={manifest}
                allowed={role !== "editor"}
                published={published}
                pageId={pageId}
                release={shown}
                content={content}
                onClose={onClose}
                onExpired={expired}
                onRestored={() => onRestored(dateOf(shown))}
              />
            )}
          </div>
          {content && page ? (
            <Canvas
              key={`${shown.revision} ${page.id}`}
              page={page}
              name={`${pageName(content, page, manifest)}, ${dateOf(shown)}`}
              revision={shown.revision}
              release={shown.revision}
              language={language}
              signedOut={false}
              device={isMobile ? undefined : device}
              onLink={follow}
              // With the focus inside the page, the dialog does not receive the key.
              onKeyDown={(event) => event.key === "Escape" && onClose()}
              onExpired={expired}
            />
          ) : (
            <div className="grid flex-1 place-content-center justify-items-center gap-3 p-6">
              {content && <p className="text-muted-foreground">This version has no pages.</p>}
              {!content && !reading.problem && <Spinner className="size-6" aria-label="Opening the version" />}
              {!content && reading.problem && (
                <Failure problem={reading.problem} onRetry={() => read(shown.revision)} />
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

interface RestoreProps {
  editor: Editor;
  manifest: Manifest;
  allowed: boolean;
  published?: Document | null;
  pageId: string;
  release: Release;
  content: Document;
  onClose: () => void;
  onExpired: () => void;
  onRestored: () => void;
}

/** Copies the version into the draft, after showing what changes in it. */
function Restore({ editor, manifest, allowed, published, pageId, release, content, ...on }: RestoreProps) {
  const document = useStore(editor.store, (state) => state.document);
  const [open, setOpen] = useState(false);
  const { busy, problem, setProblem, run } = useRequest(on.onExpired);
  const same = equal(document, content);
  const unpublished = !!published && !equal(document, published);

  async function restore() {
    await editor.flush();
    const { status, revision } = editor.store.getState();
    // These two open their own dialog.
    if (status === "conflict" || status === "signedOut") return on.onClose();
    if (status !== "saved")
      return setProblem("There are unsaved changes. Go back to the panel, fix what is marked and try again.");
    try {
      const next = await api.restore(release.revision, revision);
      editor.adopt({ revision: next, document: content }, { pageId });
    } catch (error) {
      if (codeOf(error) !== "conflict") throw error;
      const current = await api.draft();
      if (!equal(current.document, content)) {
        await editor.pull();
        return setProblem("Someone changed the draft meanwhile. This is the current summary.");
      }
      // It had already been restored: what got lost was the answer.
      editor.adopt(current, { pageId });
    }
    on.onRestored();
  }

  function explainUnfit(code?: StudioErrorCode) {
    if (code !== "validation_failed") return false;
    setProblem("This version uses sections the site no longer supports, so it cannot be restored.");
    return true;
  }

  if (!allowed || same) {
    return (
      <p className="ml-auto text-sm text-muted-foreground max-md:w-full">
        {same
          ? "Your draft is already the same as this version."
          : "Your account can see the versions, but not restore them."}
      </p>
    );
  }
  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (busy) return;
        setProblem("");
        setOpen(next);
      }}
    >
      <AlertDialogTrigger asChild>
        <Button className="ml-auto max-md:w-full">Restore this version</Button>
      </AlertDialogTrigger>
      <AlertDialogContent className="flex max-h-[90dvh] flex-col">
        <AlertDialogHeader className="text-left max-sm:place-items-start">
          <AlertDialogTitle>Restore the version from {dateOf(release)}?</AlertDialogTitle>
          <AlertDialogDescription>
            It replaces your draft. Your visitors will not see anything different until you publish.
            {unpublished &&
              " You have unpublished changes that will go away: you can undo this as long as you do not close or reload the panel."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div
          role="group"
          aria-label="What changes in your draft"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: without it, it could not be scrolled with the keyboard
          tabIndex={0}
          className="-mx-6 grid min-h-0 content-start gap-6 overflow-y-auto border-y px-6 py-4 text-sm"
        >
          <Changes before={document} after={content} manifest={manifest} hidden />
        </div>
        <ErrorText>{problem}</ErrorText>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button onClick={() => run(restore, explainUnfit)} disabled={busy}>
            {busy && <Spinner />}
            Restore
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

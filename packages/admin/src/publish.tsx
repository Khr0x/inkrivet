import type { DraftReview, Issue, Manifest, SessionInfo, StudioErrorCode } from "@inkrivet/client/studio";
import type { Editor } from "@inkrivet/editor";
import { Button } from "@inkrivet/ui/components/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@inkrivet/ui/components/sheet";
import { Spinner } from "@inkrivet/ui/components/spinner";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { useStore } from "zustand";
import { api } from "./api.ts";
import { Changes } from "./changes.tsx";
import { describeBlock, describeField, describeSiteField, explainIssue, pageName } from "./describe.ts";
import { ErrorText } from "./failure.tsx";
import { LanguagesReview } from "./languages.tsx";
import { useRequest } from "./use-request.ts";

interface PublishProps {
  editor: Editor;
  manifest: Manifest;
  role: SessionInfo["role"];
  /** Whether there is something to publish; `undefined` if unknown. */
  unpublished?: boolean;
  /** Public page offered to open at the end. */
  path: string;
  onLocate: (issue: Issue) => void;
  onPublished: () => void;
}

/** Shows everything that will change on the site and publishes it with a single confirmation. */
export function Publish({ editor, manifest, role, unpublished, path, onLocate, onPublished }: PublishProps) {
  const document = useStore(editor.store, (state) => state.document);
  const [open, setOpen] = useState(false);
  const [review, setReview] = useState<DraftReview>();
  const { busy, problem, setProblem, run } = useRequest(() => {
    setOpen(false);
    editor.expire();
  });
  const located = useRef<Issue>(undefined);
  const trigger = useRef<HTMLButtonElement>(null);

  /** What gets reviewed is what is saved, including whatever someone else changed. */
  async function prepare() {
    await editor.flush();
    const { status } = editor.store.getState();
    // These two open their own dialog.
    if (status === "conflict" || status === "signedOut") return setOpen(false);
    if (status !== "saved")
      return setProblem("There are unsaved changes. Close this, fix what is marked and try again.");
    for (let attempt = 0; attempt < 3; attempt++) {
      const next = await api.review();
      if (next.revision === editor.store.getState().revision) return setReview(next);
      await editor.pull();
    }
    setProblem("Someone is editing right now. Try again in a moment.");
  }

  async function publish() {
    const { publishedRevision, activeRevision } = await api.publish(review!.revision);
    setOpen(false);
    onPublished();
    if (activeRevision !== publishedRevision) {
      toast.info("A newer version is already published.");
      return;
    }
    toast.success("Published", {
      description: "Your site already shows it.",
      action: { label: "View the site", onClick: () => window.open(path, "_blank", "noopener") },
    });
  }

  /** The draft is no longer the one reviewed: the current one is shown, without publishing it. */
  async function startOver(code?: StudioErrorCode) {
    if (code !== "conflict" && code !== "validation_failed") return false;
    await run(prepare);
    setProblem("The content changed while you were reviewing it. This is the current summary.");
    return true;
  }

  /** Leaves out a page that is not ready, so that it does not hold back the rest. */
  function setAside(pageId: string) {
    editor.change({ pageId }, { op: "page.show", pageId, visible: false });
    setReview(undefined);
    void run(prepare);
  }

  const isNew = review && !review.published;
  // Those visitors already know would disappear from the site.
  const unready = document.pages.filter(
    ({ id, path, hidden }) =>
      !hidden &&
      path !== "/" &&
      review?.issues.some(({ pageId }) => pageId === id) &&
      !review.published?.pages.some((page) => page.id === id && !page.hidden),
  );
  const nothing = review && !isNew && review.changedPaths.length === 0;
  const drafts = document.pages.some(({ hidden }) => hidden);
  const allowed = role !== "editor";
  const ready = review && !nothing && review.issues.length === 0 && allowed;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (busy && review) return;
        setOpen(next);
        setReview(undefined);
        if (next) void run(prepare);
      }}
    >
      <SheetTrigger asChild>
        <Button
          ref={trigger}
          variant={unpublished === false ? "outline" : "default"}
          title={unpublished === false ? "Your visitors already see everything" : undefined}
          className="ml-1"
        >
          Publish
        </Button>
      </SheetTrigger>
      <SheetContent
        className="w-full gap-0 sm:max-w-lg"
        onPointerDownOutside={(event) => {
          // Pressed while it finishes closing, it would close it as soon as it opened.
          if (trigger.current?.contains(event.target as Node)) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          // The focus would go back to the Publish button instead of the field to fix.
          const issue = located.current;
          located.current = undefined;
          if (!issue) return;
          event.preventDefault();
          onLocate(issue);
        }}
      >
        <SheetHeader className="border-b">
          <SheetTitle>Publish changes</SheetTitle>
          <SheetDescription>
            {nothing
              ? `Your site is already up to date: there is nothing new to publish.${drafts ? " Drafts are left out until you show them on the site." : ""}`
              : isNew
                ? "This is the first release: the whole site will become visible."
                : "This is what your visitors will see when you publish."}
          </SheetDescription>
        </SheetHeader>
        {/* It may be long: with the focus on it, the keyboard scrolls it. */}
        <div
          role="region"
          aria-label="Summary"
          tabIndex={review ? 0 : undefined}
          className="grid flex-1 content-start gap-6 overflow-y-auto p-4 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:ring-inset"
        >
          {!review && busy && <Spinner className="mx-auto mt-10 size-6" aria-label="Reviewing the changes" />}
          {review && review.issues.length > 0 && (
            <section className="grid gap-2">
              <h3 className="font-medium">To fix first</h3>
              <ul className="grid gap-2">
                {review.issues.map((issue, index) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: the list is replaced as a whole
                  <li key={index}>
                    <IssueItem
                      issue={issue}
                      document={document}
                      manifest={manifest}
                      onLocate={() => {
                        located.current = issue;
                        setOpen(false);
                      }}
                    />
                  </li>
                ))}
              </ul>
              {unready.map((page) => (
                <div key={page.id} className="flex items-center justify-between gap-3 rounded-lg bg-muted p-3">
                  <p>Is “{pageName(document, page, manifest)}” not ready? Leave it as a draft and publish the rest.</p>
                  <Button
                    variant="outline"
                    size="sm"
                    aria-label={`Leave as a draft: ${pageName(document, page, manifest)}`}
                    onClick={() => setAside(page.id)}
                  >
                    Leave as a draft
                  </Button>
                </div>
              ))}
            </section>
          )}
          {review && !nothing && (
            <>
              <LanguagesReview document={document} published={review.published} manifest={manifest} />
              <Changes before={review.published} after={document} manifest={manifest} />
              {review.changedPaths.length > 0 && (
                <p className="text-muted-foreground">Addresses that change: {review.changedPaths.join(", ")}</p>
              )}
            </>
          )}
        </div>
        <SheetFooter className="border-t">
          <ErrorText>{problem}</ErrorText>
          {review && !nothing && !allowed && (
            <p className="text-sm text-muted-foreground">
              Your account can edit, but not publish. Tell whoever manages the site.
            </p>
          )}
          {ready && (
            <Button onClick={() => run(publish, startOver)} disabled={busy}>
              {busy && <Spinner />}
              Publish now
            </Button>
          )}
          {!review && !busy && <Button onClick={() => run(prepare)}>Try again</Button>}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

type Described = { document: Parameters<typeof pageName>[0]; manifest: Manifest };

function IssueItem({ issue, document, manifest, onLocate }: Described & { issue: Issue; onLocate: () => void }) {
  const page = document.pages.find(({ id }) => id === issue.pageId);
  const block = page?.blocks.find(({ id }) => id === issue.blockId);
  const linked = document.globals.navigation[Number(issue.field.match(/^globals\.navigation\.(\d+)\./)?.[1])];
  if (!block) {
    const { label: name } = describeSiteField(manifest, issue.field.replace(/^(seo|globals)\./, ""));
    const label = linked ? `Menu: ${linked.label || "link without a name"}` : name;
    if (!page && !/^(globals|style)\./.test(issue.field)) return <p>{`${label}. ${explainIssue(issue.code)}`}</p>;
    const where = page ? `${pageName(document, page, manifest)}: ${label}` : label;
    return <Problem where={where} what={explainIssue(issue.code)} onLocate={onLocate} />;
  }
  const { label, definition } = describeField(manifest, block, issue.field);
  // With several pages, the name of the section is not enough.
  const where = `${describeBlock(manifest, block).label}: ${label}`;
  return (
    <Problem
      where={document.pages.length > 1 ? `${pageName(document, page!, manifest)}, ${where}` : where}
      what={explainIssue(issue.code, definition?.rule)}
      onLocate={onLocate}
    />
  );
}

function Problem({ where, what, onLocate }: { where: string; what: string; onLocate: () => void }) {
  return (
    <Button
      variant="outline"
      className="grid h-auto w-full justify-start gap-0.5 py-2 text-left whitespace-normal"
      onClick={onLocate}
    >
      <span>{where}</span>
      <span className="font-normal text-destructive">{what}</span>
    </Button>
  );
}

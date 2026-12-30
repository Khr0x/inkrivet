import type { Editor, Status } from "@inkrivet/editor";
import { Button } from "@inkrivet/ui/components/button";
import { cn } from "cn";
import { useStore } from "zustand";

const texts: Record<Status, string> = {
  saved: "Saved",
  pending: "Not saved",
  saving: "Saving…",
  offline: "Offline",
  invalid: "Not saved",
  failed: "Not saved",
  conflict: "Not saved",
  signedOut: "Not saved",
};
/** The others already open their own dialog. */
const problems: Partial<Record<Status, string>> = {
  offline: "There is no connection to the server. Your changes are still here and will be saved when it is back.",
  invalid: "Fix what is marked to save.",
  failed: "It could not be saved.",
};

/** `unpublished`: saved, but visitors do not see it yet. */
export function SaveStatus({ editor, unpublished }: { editor: Editor; unpublished?: boolean }) {
  const status = useStore(editor.store, (state) => state.status);
  const quiet = ["saved", "pending", "saving"].includes(status);
  return (
    <>
      <p data-status={status} className={cn("px-1 text-sm text-muted-foreground", !quiet && "text-destructive")}>
        {texts[status]}
        {/* On a phone, the Publish button says it alone. */}
        {status === "saved" && unpublished && <span className="max-lg:hidden">, not published</span>}
      </p>
      {/* Announcing every pause while typing would be noise: only when it is done. */}
      <span role="status" className="sr-only">
        {status === "saved" ? texts.saved : ""}
      </span>
    </>
  );
}

/** Notice below the bar, where the explanation fits on a phone too. */
export function SaveProblem({ editor }: { editor: Editor }) {
  const status = useStore(editor.store, (state) => state.status);
  const message = useStore(editor.store, (state) => state.message);
  const text = problems[status];
  if (!text) return null;
  return (
    <div role="alert" className="flex items-center gap-3 border-b bg-card px-4 py-2 text-sm text-destructive">
      <p className="mr-auto">{status === "failed" ? `${text} ${message}` : text}</p>
      {status !== "invalid" && (
        <Button variant="outline" size="sm" className="text-foreground" onClick={() => editor.flush()}>
          Try again
        </Button>
      )}
    </div>
  );
}

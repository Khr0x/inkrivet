import type { Manifest, SavedSection } from "@inkrivet/client/studio";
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
import { Button } from "@inkrivet/ui/components/button";
import { Input } from "@inkrivet/ui/components/input";
import { Spinner } from "@inkrivet/ui/components/spinner";
import { ArrowLeft, Pencil, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api } from "./api.ts";
import { describeBlock } from "./describe.ts";
import { ErrorText } from "./failure.tsx";
import { MAX_NAME } from "./save-section.tsx";
import { useRequest } from "./use-request.ts";
import type { Saved } from "./use-saved.ts";

interface SavedListProps {
  manifest: Manifest;
  saved: Saved;
  onBack: () => void;
}

/** The saved sections, to rename or delete them. */
export function SavedList({ manifest, saved, onBack }: SavedListProps) {
  const { sections, setSections, onExpired } = saved;
  const [renaming, setRenaming] = useState<number>();
  const [announcement, announce] = useState("");
  const root = useRef<HTMLDivElement>(null);

  const rows = () => root.current?.querySelectorAll<HTMLElement>("[data-saved]");
  /** The button pressed is gone: the focus goes to the row that is in its place. */
  const settle = (index: number) => {
    const all = rows();
    const row = all?.[Math.min(index, all.length - 1)] ?? root.current;
    row?.querySelector<HTMLElement>("button")?.focus();
  };

  return (
    <div ref={root}>
      <div className="px-2 pb-2">
        <Button variant="ghost" autoFocus onClick={onBack}>
          <ArrowLeft /> Add section
        </Button>
      </div>
      <ul aria-label="Saved sections" className="max-h-[min(28rem,60dvh)] divide-y overflow-y-auto border-t">
        {sections.map((section, index) => {
          const { label, summary } = describeBlock(manifest, section.block);
          const close = (message: string) => {
            flushSync(() => {
              setRenaming(undefined);
              announce(message);
            });
            settle(index);
          };
          return (
            <li key={section.id} data-saved className="flex items-center gap-1 py-2 pr-2 pl-4">
              {renaming === section.id ? (
                <Rename
                  section={section}
                  onRenamed={(name) => {
                    setSections((all) => all.map((one) => (one.id === section.id ? { ...one, name } : one)));
                    close("Renamed");
                  }}
                  onCancel={() => close("")}
                  onExpired={onExpired}
                />
              ) : (
                <>
                  <span className="grid min-w-0 flex-1 gap-0.5 text-sm">
                    <span className="truncate font-medium">{section.name}</span>
                    <span className="truncate text-xs text-muted-foreground">
                      {[label, summary !== section.name && summary].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  {/* Without a tooltip: it would cover the buttons of the row above. */}
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Rename ${section.name}`}
                    onClick={() => setRenaming(section.id)}
                  >
                    <Pencil />
                  </Button>
                  <Delete
                    section={section}
                    onDeleted={() => {
                      flushSync(() => {
                        setSections((all) => all.filter(({ id }) => id !== section.id));
                        announce("Deleted");
                      });
                      settle(index);
                    }}
                    onExpired={onExpired}
                  />
                </>
              )}
            </li>
          );
        })}
      </ul>
      {!sections.length && (
        <p className="p-6 text-center text-sm text-muted-foreground">
          There are none left. To save one, open the actions of a section and choose “Save section”.
        </p>
      )}
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}

interface RenameProps {
  section: SavedSection;
  onRenamed: (name: string) => void;
  onCancel: () => void;
  onExpired: () => void;
}

function Rename({ section, onRenamed, onCancel, onExpired }: RenameProps) {
  const [name, setName] = useState(section.name);
  const { busy, problem, run } = useRequest(onExpired);
  const next = name.trim();
  return (
    <form
      data-renaming
      className="grid min-w-0 flex-1 gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (busy || !next) return;
        void run(async () => {
          await api.renameSection(section.id, next);
          onRenamed(next);
        });
      }}
    >
      <span className="flex gap-1">
        <Input
          autoFocus
          required
          aria-label="Name"
          maxLength={MAX_NAME}
          value={name}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") onCancel();
          }}
        />
        <Button type="submit" disabled={busy || !next}>
          Save
        </Button>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
          Cancel
        </Button>
      </span>
      <ErrorText>{problem}</ErrorText>
    </form>
  );
}

interface DeleteProps {
  section: SavedSection;
  onDeleted: () => void;
  onExpired: () => void;
}

function Delete({ section, onDeleted, onExpired }: DeleteProps) {
  const [open, setOpen] = useState(false);
  const { busy, problem, setProblem, run } = useRequest(onExpired);
  const gone = useRef(false);

  async function remove() {
    await run(
      async () => {
        await api.deleteSection(section.id);
        gone.current = true;
      },
      // Someone else already deleted it, or the answer got lost.
      (code) => (gone.current = code === "not_found"),
    );
    if (gone.current) setOpen(false);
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
        <Button variant="ghost" size="icon" aria-label={`Delete ${section.name}`} className="text-destructive">
          <Trash2 />
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent
        onCloseAutoFocus={(event) => {
          if (!gone.current) return;
          event.preventDefault();
          onDeleted();
        }}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>Delete “{section.name}”?</AlertDialogTitle>
          <AlertDialogDescription>
            It is deleted for every account, and this cannot be undone. The pages where you added it do not change.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ErrorText>{problem}</ErrorText>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button variant="destructive" onClick={remove} disabled={busy}>
            {busy && <Spinner />}
            Delete
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

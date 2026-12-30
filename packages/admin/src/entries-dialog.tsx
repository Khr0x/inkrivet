import type { Document, Manifest } from "@inkrivet/client/studio";
import { type Collection, entriesOf } from "@inkrivet/editor";
import { formatDate } from "@inkrivet/sdk/schema";
import { Button } from "@inkrivet/ui/components/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@inkrivet/ui/components/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@inkrivet/ui/components/dialog";
import { Plus } from "lucide-react";
import { useRef } from "react";
import { type Page, pageName } from "./describe.ts";
import { matches } from "./search.ts";

interface EntriesDialogProps {
  document: Document;
  manifest: Manifest;
  collection?: Collection;
  onClose: () => void;
  /** Already closed: time to set the focus. */
  onClosed: () => void;
  onChoose: (entry: Page) => void;
  onAdd: (collection: Collection) => void;
}

/** All the entries of a collection, to find one. */
export function EntriesDialog({ collection, onClose, onClosed, ...props }: EntriesDialogProps) {
  // While closing it is still drawn for a moment.
  const last = useRef(collection);
  if (collection) last.current = collection;
  return (
    <Dialog open={!!collection} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="gap-0 overflow-hidden p-0 sm:max-w-md"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        {last.current && <Entries {...props} collection={last.current} />}
      </DialogContent>
    </Dialog>
  );
}

type EntriesProps = Pick<EntriesDialogProps, "document" | "manifest" | "onChoose" | "onAdd"> & {
  collection: Collection;
};

function Entries({ document, manifest, collection, onChoose, onAdd }: EntriesProps) {
  const { label, item, date } = collection;
  const entries = entriesOf(document, collection);
  return (
    <>
      <DialogHeader className="p-4 pb-2 text-left">
        <DialogTitle>{label}</DialogTitle>
        <DialogDescription>
          {date ? "The newest first, as on the site." : "In the same order as on the site."}
        </DialogDescription>
      </DialogHeader>
      <Command label={`Search in ${label}`} filter={matches}>
        <CommandInput autoFocus placeholder="Search by name…" />
        <CommandList label={label} className="max-h-[min(28rem,60dvh)]">
          <CommandEmpty>Nothing has that name.</CommandEmpty>
          <CommandGroup>
            {entries.map((entry) => {
              const name = pageName(document, entry, manifest);
              const day = date ? formatDate(String(entry.blocks[0]?.props[date] ?? ""), "en", "medium") : "";
              return (
                <CommandItem
                  key={entry.id}
                  value={entry.id}
                  keywords={[name]}
                  onSelect={() => onChoose(entry)}
                  className="grid gap-0.5 py-2.5"
                >
                  <span className="truncate font-medium">{name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {[entry.hidden && "Draft", day, entry.path].filter(Boolean).join(" · ")}
                  </span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        </CommandList>
      </Command>
      <div className="border-t p-2">
        <Button variant="ghost" className="w-full" onClick={() => onAdd(collection)}>
          <Plus /> Add {item.toLowerCase()}
        </Button>
      </div>
    </>
  );
}

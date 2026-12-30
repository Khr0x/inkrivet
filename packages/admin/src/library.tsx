import type { Manifest, SavedSection } from "@inkrivet/client/studio";
import { isEntryBlock } from "@inkrivet/editor";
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
import { useState } from "react";
import { definitionOf, describeBlock, tabOf } from "./describe.ts";
import { Failure } from "./failure.tsx";
import { SavedList } from "./saved-list.tsx";
import { Sketch } from "./sketch.tsx";
import { matches } from "./search.ts";
import type { Saved } from "./use-saved.ts";

type Definition = Manifest["blocks"][number];

/** What it says, without what goes with it: links, anchors or a background. Of columns, what can go in them. */
const contentsOf = ({ fields }: Definition) =>
  Object.values(fields)
    .filter((field) => tabOf(field) === "content" && field.rule.kind !== "anchor" && field.rule.kind !== "link")
    .filter(({ rule, required }) => rule.kind !== "media" || required)
    .flatMap(({ label, rule }) => (rule.kind === "columns" ? rule.pieces.map(({ label }) => label) : label))
    .join(", ");

interface LibraryProps {
  manifest: Manifest;
  saved: Saved;
  open: boolean;
  onClose: () => void;
  onChoose: (definition: Definition) => void;
  onChooseSaved: (section: SavedSection) => void;
  /** Already closed: time to set the focus. */
  onClosed: () => void;
}

/** The section types installed on the site, and the ones kept to use them again. */
export function Library({ manifest, saved, open, onClose, onChoose, onChooseSaved, onClosed }: LibraryProps) {
  /** The saved ones, to rename or delete them. */
  const [managing, setManaging] = useState(false);
  const { sections, problem } = saved;
  // The one of a collection comes with each entry.
  const available = manifest.blocks.filter((block) => !isEntryBlock(manifest, block));
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="gap-0 overflow-hidden p-0 sm:max-w-md"
        onEscapeKeyDown={(event) => {
          // There it only leaves the name as it was.
          if ((event.target as Element).closest("[data-renaming]")) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          setManaging(false);
          onClosed();
        }}
      >
        <DialogHeader className="p-4 pb-2 text-left">
          <DialogTitle>{managing ? "Saved sections" : "Add section"}</DialogTitle>
          <DialogDescription>
            {managing
              ? "Deleting one does not change the pages where you already added it."
              : "It is added to the draft. Your visitors will see it when you publish."}
          </DialogDescription>
        </DialogHeader>
        {managing ? (
          <SavedList manifest={manifest} saved={saved} onBack={() => setManaging(false)} />
        ) : (
          <>
            <Command label="Search sections" filter={matches}>
              <CommandInput autoFocus placeholder="Search by name…" />
              <CommandList label="Available sections" className="max-h-[min(28rem,60dvh)]">
                <CommandEmpty>No section has that name.</CommandEmpty>
                {sections.length > 0 && (
                  <CommandGroup heading="Saved">
                    {sections.map((section) => {
                      const { label, summary } = describeBlock(manifest, section.block);
                      return (
                        <CommandItem
                          key={section.id}
                          value={`saved ${section.id}`}
                          keywords={[section.name, label]}
                          disabled={!section.usable}
                          onSelect={() => onChooseSaved(section)}
                          className="gap-3 py-2"
                        >
                          <Sketch fields={definitionOf(manifest, section.block)?.fields ?? {}} />
                          <span className="grid min-w-0 gap-0.5">
                            <span className="truncate font-medium">{section.name}</span>
                            <span className="truncate text-xs text-muted-foreground">
                              {section.usable
                                ? [label, summary !== section.name && summary].filter(Boolean).join(" · ")
                                : "The site has changed and no longer accepts it."}
                            </span>
                          </span>
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                )}
                <CommandGroup heading={sections.length > 0 ? "New" : undefined}>
                  {available.map((block) => (
                    <CommandItem
                      key={`${block.type}@${block.version}`}
                      value={`${block.type}@${block.version}`}
                      keywords={[block.label]}
                      onSelect={() => onChoose(block)}
                      className="gap-3 py-2"
                    >
                      <Sketch fields={block.fields} />
                      <span className="grid min-w-0 gap-0.5">
                        <span className="font-medium">{block.label}</span>
                        <span className="line-clamp-2 text-xs text-muted-foreground">{contentsOf(block)}</span>
                      </span>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
            {problem && <Failure problem={`The saved sections did not load. ${problem}`} onRetry={saved.refresh} />}
            {sections.length > 0 && (
              <div className="border-t p-2">
                <Button variant="ghost" className="w-full" onClick={() => setManaging(true)}>
                  Rename or delete the saved ones
                </Button>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

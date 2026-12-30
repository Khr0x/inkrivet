import type { Manifest } from "@inkrivet/client/studio";
import { Button } from "@inkrivet/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@inkrivet/ui/components/dropdown-menu";
import { ArrowDown, ArrowUp, Bookmark, Copy, Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import type { ReactNode } from "react";
import type { Box } from "./canvas.tsx";
import { type Block, type Page, definitionOf, describeBlock, fixedSections } from "./describe.ts";
import { IconButton } from "./icon-button.tsx";

/** What can be done with the sections of the open page. */
export interface SectionActions {
  /** Opens the library. Whichever is chosen will end up at that position. */
  add: (index: number) => void;
  move: (block: Block, to: number) => void;
  duplicate: (block: Block) => void;
  /** Asks for a name, and keeps a copy to add it to other pages. */
  save: (block: Block) => void;
  toggle: (block: Block) => void;
  remove: (block: Block) => void;
}

interface SectionProps {
  manifest: Manifest;
  page: Page;
  block: Block;
  actions: SectionActions;
}

interface SectionMenuProps extends SectionProps {
  /** With what depends on the order. Only where the list is in sight. */
  ordering?: boolean;
  /** The button that opens it. */
  children: ReactNode;
}

export function SectionMenu({ manifest, page, block, actions, ordering = false, children }: SectionMenuProps) {
  const index = page.blocks.indexOf(block);
  const first = fixedSections(manifest, page);
  // The data of an entry: it goes away with it.
  if (index < first) return null;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        onCloseAutoFocus={(event) => {
          // The action may have taken the focus elsewhere.
          if (document.activeElement !== document.body) event.preventDefault();
        }}
      >
        {ordering && (
          <>
            <DropdownMenuItem disabled={index === first} onSelect={() => actions.move(block, index - 1)}>
              <ArrowUp /> Move up
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={index === page.blocks.length - 1}
              onSelect={() => actions.move(block, index + 1)}
            >
              <ArrowDown /> Move down
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => actions.add(index + 1)}>
              <Plus /> Add below
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        {/* Without its definition it is unknown which anchors to change. */}
        <DropdownMenuItem disabled={!definitionOf(manifest, block)} onSelect={() => actions.duplicate(block)}>
          <Copy /> Duplicate
        </DropdownMenuItem>
        <DropdownMenuItem disabled={!definitionOf(manifest, block)} onSelect={() => actions.save(block)}>
          <Bookmark /> Save section
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => actions.toggle(block)}>
          {block.visible ? <EyeOff /> : <Eye />} {block.visible ? "Hide" : "Show"}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(block)}>
          <Trash2 /> Remove
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const TOOLS_HEIGHT = 46;

/** Over the canvas, next to the selected section. */
export function SectionTools({ manifest, page, block, actions, box }: SectionProps & { box: Box }) {
  const index = page.blocks.indexOf(block);
  const first = fixedSections(manifest, page);
  const { label } = describeBlock(manifest, block);
  const last = page.blocks.length - 1;
  const { top, bottom, page: sheet } = box;
  // Follows the section as long as some of it is in sight.
  const y = Math.min(Math.max(top, sheet.top) + 8, bottom - TOOLS_HEIGHT);
  const inside = (edge: number) => edge > sheet.top + 12 && edge < sheet.bottom - 12;
  return (
    <div role="group" aria-label={`Section ${label}`} data-section-tools>
      {index >= first && y >= sheet.top && y < sheet.bottom - TOOLS_HEIGHT && (
        <div
          className="absolute flex rounded-lg border bg-card p-0.5 shadow-md"
          style={{ top: y, right: sheet.right + 16 }}
        >
          {/* Not `disabled`: keyboard users would lose the focus on reaching the end. */}
          <IconButton
            label="Move up"
            aria-disabled={index === first}
            className="aria-disabled:opacity-40"
            onClick={() => actions.move(block, index - 1)}
          >
            <ArrowUp />
          </IconButton>
          <IconButton
            label="Move down"
            aria-disabled={index === last}
            className="aria-disabled:opacity-40"
            onClick={() => actions.move(block, index + 1)}
          >
            <ArrowDown />
          </IconButton>
          <IconButton
            label="Duplicate"
            disabled={!definitionOf(manifest, block)}
            onClick={() => actions.duplicate(block)}
          >
            <Copy />
          </IconButton>
          <IconButton label="Hide" onClick={() => actions.toggle(block)}>
            <EyeOff />
          </IconButton>
          <IconButton label="Remove" onClick={() => actions.remove(block)}>
            <Trash2 />
          </IconButton>
        </div>
      )}
      {/* As wide as what is in sight of the page: the buttons are centered in it. */}
      <div className="absolute top-0" style={{ left: sheet.left, right: sheet.right }}>
        {index >= first && inside(top) && (
          <Insert label="Add section before" y={top} onClick={() => actions.add(index)} />
        )}
        {inside(bottom) && <Insert label="Add section after" y={bottom} onClick={() => actions.add(index + 1)} />}
      </div>
    </div>
  );
}

const Insert = ({ label, y, onClick }: { label: string; y: number; onClick: () => void }) => (
  <Button
    variant="outline"
    size="icon-xs"
    aria-label={label}
    title={label}
    className="absolute left-1/2 -translate-1/2 rounded-full bg-card shadow-md"
    style={{ top: y }}
    onClick={onClick}
  >
    <Plus />
  </Button>
);

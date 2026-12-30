// What the section and page buttons do: the change, its notice and where the focus goes.
import type { Manifest } from "@inkrivet/client/studio";
import { type Editor, collectionOf, copyBlock, countLinks, entriesOf } from "@inkrivet/editor";
import { toast } from "sonner";
import { type Block, type Page, definitionOf, describeBlock, fixedSections, pageName } from "./describe.ts";
import { navigate, pathTo } from "./route.ts";
import type { SectionActions } from "./section-actions.tsx";
import type { PageActions } from "./page-list.tsx";
import type { Focus } from "./use-focus.ts";
import type { Undo } from "./use-undo.ts";

interface SectionContext {
  editor: Editor;
  manifest: Manifest;
  page: Page;
  /** The open section. */
  block?: Block;
  /** On mobile, removing the open one goes back to the page instead of opening another. */
  isMobile: boolean;
  undo: Undo;
  focus: Focus;
  show: (target: { pageId: string; blockId: string }) => void;
  announce: (text: string) => void;
}

/** Those for the sections of `page`. `insert` adds one already prepared and opens it. */
export function sectionCommands({
  editor,
  manifest,
  page,
  block,
  isMobile,
  undo,
  focus,
  show,
  announce,
}: SectionContext) {
  const { id: pageId, blocks } = page;
  const labelOf = (block: Block) => describeBlock(manifest, block).label;

  function insert(block: Block, index: number) {
    const place = { pageId, blockId: block.id };
    const after = blocks.slice(0, index).map(({ id }) => id);
    editor.change(place, { op: "block.insert", pageId, block, after });
    show(place);
  }

  const actions: Omit<SectionActions, "add" | "save"> = {
    move(block, to) {
      const order = blocks.map(({ id }) => id);
      const from = order.indexOf(block.id);
      if (to === from || to < fixedSections(manifest, page) || to >= order.length) return;
      order.splice(to, 0, ...order.splice(from, 1));
      editor.change({ pageId, blockId: block.id }, { op: "block.order", pageId, order });
      announce(`${labelOf(block)}, position ${to + 1} of ${order.length}`);
    },
    duplicate(block) {
      const definition = definitionOf(manifest, block);
      if (!definition) return;
      insert(copyBlock(block, definition, blocks, manifest), blocks.indexOf(block) + 1);
      const text = { description: "You are editing the copy." };
      undo.untilNextChange(toast.success(`Duplicated “${labelOf(block)}”`, text));
    },
    toggle(block) {
      const visible = !block.visible;
      // The canvas controls go away with it, and the notice in the form, when showing it.
      const vanishes = document.activeElement?.closest("[data-section-tools], form");
      const place = { pageId, blockId: block.id };
      editor.change(place, { op: "block.show", ...place, visible });
      announce(`${labelOf(block)}, ${visible ? "visible" : "hidden"}`);
      if (vanishes) focus.heading();
    },
    remove(removed) {
      const index = blocks.indexOf(removed);
      const place = { pageId, blockId: removed.id };
      editor.change(place, { op: "block.remove", ...place });
      if (removed === block) {
        const neighbor = isMobile ? undefined : (blocks[index + 1] ?? blocks[index - 1]);
        navigate(neighbor ? pathTo(pageId, neighbor.id) : pathTo(pageId), { replace: true });
      }
      undo.untilNextChange(toast(`Removed “${labelOf(removed)}”`, { action: undo.action }));
    },
  };
  return { ...actions, insert };
}

interface PageContext {
  editor: Editor;
  manifest: Manifest;
  /** The open page. */
  page?: Page;
  undo: Undo;
  announce: (text: string) => void;
}

type PageCommands = Pick<PageActions, "toggle" | "move" | "remove">;

export function pageCommands({ editor, manifest, page, undo, announce }: PageContext): PageCommands {
  const nameOf = (page: Page) => pageName(editor.store.getState().document, page, manifest);
  return {
    toggle(entry) {
      const { id: pageId, hidden: visible = false } = entry;
      editor.change({ pageId }, { op: "page.show", pageId, visible });
      const text = visible
        ? { title: `“${nameOf(entry)}” is ready`, description: "Your visitors will see it when you publish." }
        : {
            title: `“${nameOf(entry)}” is a draft`,
            description: "Your visitors will stop seeing it when you publish.",
          };
      undo.untilNextChange(toast.success(text.title, { description: text.description, action: undo.action }));
    },
    move(entry, to) {
      const entries = entriesOf(editor.store.getState().document, collectionOf(manifest, entry)!);
      const order = entries.map(({ id }) => id);
      const from = order.indexOf(entry.id);
      if (from < 0 || to < 0 || to >= order.length) return;
      order.splice(to, 0, ...order.splice(from, 1));
      editor.change({ pageId: page?.id ?? entry.id }, { op: "site.pages", order });
      announce(`${nameOf(entry)}, position ${to + 1} of ${order.length}`);
    },
    remove(removed) {
      const { document } = editor.store.getState();
      const links = countLinks(document, manifest, removed);
      const name = pageName(document, removed, manifest);
      editor.change({ pageId: removed.id }, { op: "page.remove", pageId: removed.id });
      if (removed.id === page?.id) navigate(pathTo(), { replace: true });
      const broken = links === 1 ? "One button or link leads" : `${links} buttons or links lead`;
      const id = toast(`Removed the page “${name}”`, {
        description: links > 0 ? `${broken} to it. Change that before publishing.` : undefined,
        action: undo.action,
      });
      undo.untilNextChange(id);
    },
  };
}

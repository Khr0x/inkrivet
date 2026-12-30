import type { Document, Issue, Manifest } from "@inkrivet/client/studio";
import type { Editor } from "@inkrivet/editor";
import type { Piece } from "@inkrivet/sdk/schema";
import { Button } from "@inkrivet/ui/components/button";
import { FieldDescription } from "@inkrivet/ui/components/field";
import { Ellipsis } from "lucide-react";
import { useStore } from "zustand";
import {
  type Block,
  type Page,
  type Tab,
  definitionOf,
  describeBlock,
  iconOf,
  locate,
  pageName,
  rowOf,
} from "./describe.ts";
import { FieldTabs } from "./field-tabs.tsx";
import type { FormContext } from "./fields.tsx";
import { IconButton } from "./icon-button.tsx";
import type { PieceActions } from "./piece-actions.tsx";
import { PieceForm } from "./piece-form.tsx";
import { type SectionActions, SectionMenu } from "./section-actions.tsx";

interface BlockFormProps {
  editor: Editor;
  manifest: Manifest;
  page: Page;
  block: Block;
  actions: SectionActions;
  /** Those of its columns, if it has them. */
  pieces?: PieceActions;
  /** The open one, inside a column. */
  piece?: Piece;
  /** Without it, goes back to the section. */
  onPiece: (piece?: Piece) => void;
  /** It stays when going from one section to another. */
  tab: Tab;
  onTab: (tab: Tab) => void;
  /** Of an entry visitors cannot see: lets them. */
  onShowPage: () => void;
}

export function BlockForm({
  editor,
  manifest,
  page,
  block,
  actions,
  pieces,
  piece,
  onPiece,
  tab,
  onTab,
  onShowPage,
}: BlockFormProps) {
  const issues = useStore(editor.store, (state) => state.issues);
  const document = useStore(editor.store, (state) => state.document);
  const known = definitionOf(manifest, block);
  const row = rowOf(manifest, block);
  const Icon = iconOf(manifest, block);
  const own = issues.filter((issue: Issue) => issue.blockId === block.id);

  const context: FormContext = {
    links: linksFrom(document, page, manifest),
    issue: (path) => own.find(({ field }) => field === path)?.code,
    wrong: (path) => own.some(({ field }) => field === path || field.startsWith(`${path}.`)),
    edit: (field, value, options) => editor.edit({ pageId: page.id, blockId: block.id, field }, value, options),
    expire: editor.expire,
    columns: row && pieces && { definitions: row.definitions, actions: pieces, open: onPiece },
  };
  const tabs = { context, tab, onTab };

  if (row && pieces && piece) {
    return (
      <PieceForm
        key={piece.id}
        section={known!.label}
        onBack={() => onPiece()}
        row={row}
        piece={piece}
        prefix={`${locate(manifest, block, piece.id).path}.`}
        actions={pieces}
        {...tabs}
      />
    );
  }
  return (
    <form onSubmit={(event) => event.preventDefault()} className="grid gap-5 p-4 pb-16">
      <div className="grid gap-1">
        <div className="flex items-center justify-between gap-2">
          <h1
            tabIndex={-1}
            className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight outline-none"
          >
            <Icon aria-hidden className="size-4.5 shrink-0" />
            <span className="truncate">{known?.label ?? block.type}</span>
          </h1>
          <SectionMenu manifest={manifest} page={page} block={block} actions={actions}>
            <IconButton label="Section actions" className="-my-1">
              <Ellipsis />
            </IconButton>
          </SectionMenu>
        </div>
        {page.hidden && page.blocks[0] === block && (
          <div className="mt-2 flex items-center justify-between gap-3">
            <FieldDescription>It is a draft: your visitors cannot see it.</FieldDescription>
            <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={onShowPage}>
              Show on the site
            </Button>
          </div>
        )}
        {!block.visible && (
          <div className="flex items-center justify-between gap-3">
            <FieldDescription>It is hidden: it does not show on the site.</FieldDescription>
            <Button type="button" variant="outline" size="sm" onClick={() => actions.toggle(block)}>
              Show
            </Button>
          </div>
        )}
      </div>
      {!known && <p>This section was made with another version of the site and cannot be edited here.</p>}
      {known && <FieldTabs fields={known.fields} values={block.props} {...tabs} />}
    </form>
  );
}

/** Targets that exist: the pages of the site and the anchors of this one. */
export function linksFrom(document: Document, page: Page, manifest: Manifest) {
  const anchors = page.blocks.flatMap((block) =>
    Object.entries(definitionOf(manifest, block)?.fields ?? {})
      .filter(([name, { rule }]) => rule.kind === "anchor" && block.props[name])
      .map(([name]) => ({ value: `#${block.props[name]}`, label: describeBlock(manifest, block).label })),
  );
  const pages = document.pages.filter(({ hidden }) => !hidden);
  const named = pages.map((page) => ({
    value: page.path,
    label: page.seo.title || pageName(document, page, manifest),
  }));
  return [...named, ...anchors];
}

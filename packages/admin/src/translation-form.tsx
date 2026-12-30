import type { Document, Manifest } from "@inkrivet/client/studio";
import {
  type Editor,
  type Language,
  type Original,
  isBlank,
  mainLanguage,
  originals,
  outdatedIn,
  withLevel,
} from "@inkrivet/editor";
import { type Piece, type RichText, fieldIn } from "@inkrivet/sdk/schema";
import { Badge } from "@inkrivet/ui/components/badge";
import { Button } from "@inkrivet/ui/components/button";
import { FieldDescription, FieldGroup } from "@inkrivet/ui/components/field";
import { ChevronLeft } from "lucide-react";
import { useEffect, useRef } from "react";
import { useStore } from "zustand";
import { linksFrom } from "./block-form.tsx";
import {
  type Block,
  type FieldDefinition,
  type Page,
  definitionOf,
  describeBlock,
  describeField,
  describePiece,
  iconOf,
  locate,
  rowOf,
  textOf,
  wordsAt,
} from "./describe.ts";
import { FieldControl, type FormContext } from "./fields.tsx";

interface TranslationFormProps {
  editor: Editor;
  manifest: Manifest;
  page: Page;
  block: Block;
  /** The open one, inside a column: only its texts. */
  piece?: Piece;
  /** Back to the whole section. */
  onBack: () => void;
  language: Language;
  /** What visitors see, to know which originals changed. */
  published?: Document | null;
  /** Path of the one being written on the page. */
  writing?: string;
}

/** The words of a text as they are stored: the level of a heading is the one of the original. */
export const wordToStore = (value: unknown) => (isBlank(value) ? undefined : withLevel(value as RichText, undefined));

/** Everything a section says, to write it in another language. */
export function TranslationForm({
  editor,
  manifest,
  page,
  block,
  piece,
  onBack,
  language,
  published,
  writing,
}: TranslationFormProps) {
  const issues = useStore(editor.store, (state) => state.issues);
  const document = useStore(editor.store, (state) => state.document);
  const known = definitionOf(manifest, block);
  const row = rowOf(manifest, block);
  const Icon = iconOf(manifest, block);
  const { code } = language;

  const prefix = piece ? `${locate(manifest, block, piece.id).path}.` : "";
  const texts = originals(known?.fields ?? {}, block.props, code).filter(
    // Those to the site itself already lead to the page in this language.
    ({ path, field, value, word }) =>
      path.startsWith(prefix) && (field.rule.kind !== "link" || word !== undefined || /^[a-z]+:/i.test(String(value))),
  );
  const before = published?.pages.find(({ id }) => id === page.id)?.blocks.find(({ id }) => id === block.id);
  const outdated = outdatedIn(manifest, before, block, code);
  const open = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: it follows what is written on the page
  useEffect(() => {
    open.current?.scrollIntoView({ block: "nearest" });
  }, [writing]);
  const own = issues.filter(({ blockId }) => blockId === block.id);

  function control(original: Original, index: number) {
    const { path, field, value, word, option } = original;
    const place = fieldIn(path, code);
    function store(next: unknown, options?: { typing?: boolean }) {
      let stored = field.rule.kind === "text" ? wordToStore(next) : next || undefined;
      if (option !== undefined) {
        // They are kept together, by what they say in the main language.
        const { [option]: _, ...rest } = (wordsAt(block, path, code) ?? {}) as Record<string, unknown>;
        const names = stored === undefined ? rest : { ...rest, [option]: stored };
        stored = Object.keys(names).length ? names : undefined;
      }
      editor.edit({ pageId: page.id, blockId: block.id, field: place }, stored, options);
    }
    const context: FormContext = {
      links: linksFrom(document, page, manifest),
      issue: () => (option === undefined ? own.find((issue) => issue.field === place)?.code : undefined),
      wrong: () => false,
      edit: (_, next, options) => store(next, options),
      expire: editor.expire,
      placeholder: textOf(value),
    };
    const { label } = describeField(manifest, block, path);
    return (
      <div
        key={`${path} ${option ?? ""}`}
        ref={path === writing ? open : undefined}
        data-writing={path === writing || undefined}
        className="-m-2 grid scroll-m-4 gap-1.5 rounded-md p-2 data-writing:bg-selected"
      >
        <FieldControl
          path={option === undefined ? place : `${place}.${index}`}
          field={{
            ...(field as FieldDefinition),
            label: option === undefined ? label : `${label}: ${option}`,
            required: false,
          }}
          value={word}
          context={context}
        />
        {outdated.some((text) => text.path === path && text.option === option) && (
          <FieldDescription>The text in {mainLanguage(document).label} changed. Check this one.</FieldDescription>
        )}
      </div>
    );
  }

  const section = describeBlock(manifest, block).label;
  return (
    <form onSubmit={(event) => event.preventDefault()} className="grid gap-5 p-4 pb-16">
      <div className="grid gap-1">
        {piece && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="-mt-1.5 -ml-2 justify-self-start gap-1 px-2 text-muted-foreground"
            onClick={onBack}
          >
            <ChevronLeft /> <span className="sr-only">Back to </span>
            {section}
          </Button>
        )}
        <div className="flex items-center justify-between gap-2">
          <h1
            tabIndex={-1}
            className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight outline-none"
          >
            <Icon aria-hidden className="size-4.5 shrink-0" />
            <span className="truncate">{piece && row ? describePiece(row.definitions, piece).label : section}</span>
          </h1>
          <Badge variant="secondary" lang={code}>
            {language.label}
          </Badge>
        </div>
        {!texts.length && <FieldDescription>There is nothing to translate here.</FieldDescription>}
      </div>
      <FieldGroup className="gap-5">{texts.map(control)}</FieldGroup>
    </form>
  );
}

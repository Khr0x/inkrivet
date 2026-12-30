import { type Flag, type Range, linkAround, mark, marksAt, setLevel, toLink, unformat } from "@inkrivet/editor";
import { type Level, type RichText, plainText } from "@inkrivet/sdk/schema";
import { Button } from "@inkrivet/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@inkrivet/ui/components/dropdown-menu";
import { Input } from "@inkrivet/ui/components/input";
import { Separator } from "@inkrivet/ui/components/separator";
import {
  AArrowDown,
  AArrowUp,
  Baseline,
  Bold,
  Check,
  ChevronDown,
  Ellipsis,
  Italic,
  Languages,
  Link,
  PanelRight,
  RemoveFormatting,
  Strikethrough,
  Underline,
  Unlink,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { ALIGN } from "./align.ts";
import type { Sheet } from "./canvas.tsx";
import { type Rule, LINK_HINT, explainIssue } from "./describe.ts";
import { LinkList } from "./fields.tsx";
import { Note } from "./languages.tsx";
import { IconButton } from "./icon-button.tsx";
import { type Look, alignmentOf, tryOn } from "./look.ts";
import { ScaleHandle } from "./scale-handle.tsx";
import { useText } from "./use-text.ts";
import { useTextScale } from "./use-text-scale.ts";

const PRESSED = "aria-pressed:bg-selected aria-pressed:shadow-selected";
const [BAR_HEIGHT, GAP] = [42, 12];
/** The widest it gets, so it never leaves the canvas. */
const BAR_WIDTH = 462;
/** With Ctrl or Command, and those in capitals also with Shift. */
const KEYS: Record<string, Flag> = { b: "bold", i: "italic", u: "underline", X: "strike" };
/** What a text without a color of its own has: menus need a value. */
const NO_COLOR = "";
const PLAIN: readonly Level[] = [];
/** What a corner moves to double the size, at most: otherwise a wide text would hardly change. */
const REACH = 240;

interface TextEditorProps {
  sheet: Sheet;
  blockId: string;
  field: string;
  /** Where the page was pressed, in its own pixels. */
  at?: { x: number; y: number };
  label: string;
  value: RichText;
  /** What it can have. Without it, only words in a single line. */
  format: Extract<Rule, { kind: "text" }>["format"];
  links: { value: string; label: string }[];
  /** Of the section or the piece it is in. Without it, only its words change. */
  look?: Look;
  /** In another language, what it says in the main one. */
  original?: RichText;
  /** Those it can be written in. Without it, the site has only one. */
  languages?: { code: string; label: string; note: string }[];
  /** The one it is being written in. */
  language: string;
  onLanguage: (code: string) => void;
  /** Goes to the next text to translate. Without any left, nothing happens. */
  onNext?: (sheet: Sheet) => boolean;
  onChange: (value: RichText, options?: { typing?: boolean }) => void;
  /** Something else was pressed. */
  onLeave: () => void;
  /** Finished with the keyboard: the focus has to go somewhere. */
  onDone: () => void;
}

/** A text of the page while it is written on it, with its format bar. */
export function TextEditor({
  sheet,
  label,
  value,
  format,
  links,
  look,
  original,
  languages,
  language,
  onLanguage,
  onNext,
  onChange,
  onLeave,
  onDone,
  ...text
}: TextEditorProps) {
  const [linking, setLinking] = useState<Range>();
  const levels = format?.levels ?? PLAIN;
  const colors = format?.colors ?? [];
  const { range, box, focus, insert } = useText({
    ...text,
    view: sheet.view,
    value,
    placeholder: original,
    levels,
    lines: !!format,
    onChange,
    onKeyDown,
    reveal: sheet.reveal,
  });
  /** Without a selection, the whole text. */
  const target = range.from === range.to ? { from: 0, to: plainText(value).length } : range;
  const marks = marksAt(value, target);
  const around = range.from === range.to ? linkAround(value, range.from) : undefined;
  const level = (typeof value !== "string" && value.level) || levels[0];

  const { view } = sheet;
  const size = useTextScale(view, text.field, `h${level}`, look);
  const [resizing, setResizing] = useState(false);
  const smaller = size?.steps[size.current - 1];
  const larger = size?.steps[size.current + 1];
  const alignment = look && alignmentOf(view, text.field, look);
  const Aligned = alignment && ALIGN[alignment.chosen];

  const toggle = (name: Flag) => onChange(mark(value, target, { [name]: !marks[name] }));
  const startLink = () => target.to > 0 && setLinking(around ?? target);

  function onKeyDown(event: KeyboardEvent) {
    // Escape only leaves its size as it was.
    if (event.isComposing || resizing) return;
    if (event.key === "Enter" || event.key === "Escape") {
      event.preventDefault();
      // While translating, with this key any text goes to the next one.
      const jumps = !!onNext && (event.metaKey || event.ctrlKey);
      // In a heading, a line break is the exception.
      const breaks = event.key === "Enter" && !jumps && format && (event.shiftKey || !levels.length);
      if (breaks) insert("\n");
      else if (!(event.key === "Enter" && onNext?.(sheet))) onDone();
      return;
    }
    if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
    const key = event.shiftKey ? event.key.toUpperCase() : event.key.toLowerCase();
    const flag = KEYS[key];
    if (!flag && key !== "k") return;
    event.preventDefault();
    if (!format) return;
    if (flag) toggle(flag);
    else startLink();
  }

  useEffect(() => {
    function onOutside({ target }: Event) {
      if (!(target instanceof Element && target.closest("[data-keep-writing]"))) onLeave();
    }
    document.addEventListener("pointerdown", onOutside);
    document.addEventListener("focusin", onOutside);
    return () => {
      document.removeEventListener("pointerdown", onOutside);
      document.removeEventListener("focusin", onOutside);
    };
  });

  if (!box) return null;
  const { x, y, scale, height } = sheet;
  const [top, bottom, left] = [y + box.top * scale, y + box.bottom * scale, x + box.left * scale];
  if (bottom < 0 || top > height) return null;
  const above = top - GAP - BAR_HEIGHT;
  const barTop = Math.min(Math.max(above >= 8 ? above : bottom + GAP, 8), height - BAR_HEIGHT - 8);
  const [width, tall] = [(box.right - box.left) * scale, bottom - top];
  const diagonal = Math.hypot(width, tall);
  return (
    <>
      <div
        className="pointer-events-none absolute rounded-xs border-2 border-primary"
        style={{ top: top - 5, left: left - 7, width: width + 14, height: tall + 10 }}
      />
      {look && size && bottom + 5 < height && (
        <div data-keep-writing>
          <ScaleHandle
            view={view}
            scale={size}
            horizontal
            sizeAt={(from, { x, y }) => from * (1 + (x * width + y * tall) / diagonal / Math.min(diagonal, REACH))}
            onTry={(value) => tryOn(view, look.owner, size.name, value)}
            onChoose={(value) => look.onChoose(size.name, value)}
            onBusy={setResizing}
            className="absolute flex size-6 -translate-1/2 cursor-nwse-resize items-center justify-center rounded-full focus-visible:ring-3 focus-visible:ring-ring/50"
            style={{ left: left + width + 6, top: bottom + 4 }}
          >
            <span className="size-3.5 rounded-full border-2 border-primary bg-card shadow-md" />
          </ScaleHandle>
        </div>
      )}
      <div
        role="toolbar"
        aria-label={`Format of ${label}`}
        data-keep-writing
        className="absolute z-10 flex cursor-default items-center gap-0.5 rounded-lg border bg-card p-0.5 shadow-md"
        style={{ top: barTop, left: `max(8px, min(${left - 7}px, 100% - ${BAR_WIDTH + 8}px))` }}
        // The text keeps its focus and its selection.
        onMouseDown={(event) => {
          if (!(event.target instanceof HTMLInputElement)) event.preventDefault();
        }}
      >
        {linking ? (
          <LinkForm
            initial={marksAt(value, linking).link}
            links={links}
            onClose={(link) => {
              if (link !== null) onChange(mark(value, linking, { link }));
              setLinking(undefined);
              focus();
            }}
          />
        ) : (
          <>
            {levels.length > 1 && (
              <>
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      aria-label={`H${level}, heading level`}
                      title="Heading level"
                      className="gap-1 px-2.5"
                    >
                      H{level} <ChevronDown className="size-3.5" />
                    </Button>
                  </DropdownMenuTrigger>
                  <Menu onClosed={focus}>
                    <DropdownMenuRadioGroup
                      value={String(level)}
                      onValueChange={(next) => onChange(setLevel(value, Number(next) as Level, levels))}
                    >
                      {[...levels].sort().map((level) => (
                        <DropdownMenuRadioItem key={level} value={String(level)}>
                          Heading {level}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </Menu>
                </DropdownMenu>
                <Separator orientation="vertical" className="mx-0.5 h-5!" />
              </>
            )}
            {format && (
              <>
                <IconButton label="Bold" aria-pressed={!!marks.bold} className={PRESSED} onClick={() => toggle("bold")}>
                  <Bold />
                </IconButton>
                <IconButton
                  label="Italic"
                  aria-pressed={!!marks.italic}
                  className={PRESSED}
                  onClick={() => toggle("italic")}
                >
                  <Italic />
                </IconButton>
                <IconButton
                  label="Link"
                  aria-pressed={!!(marks.link || around)}
                  className={PRESSED}
                  onClick={startLink}
                >
                  <Link />
                </IconButton>
              </>
            )}
            {colors.length > 0 && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <IconButton label="Text color">
                    <Baseline />
                  </IconButton>
                </DropdownMenuTrigger>
                <Menu onClosed={focus}>
                  <DropdownMenuRadioGroup
                    value={marks.color ?? NO_COLOR}
                    onValueChange={(color) => onChange(mark(value, target, { color }))}
                  >
                    <DropdownMenuRadioItem value={NO_COLOR}>Default</DropdownMenuRadioItem>
                    {colors.map((color) => (
                      <DropdownMenuRadioItem key={color.value} value={color.value}>
                        {color.label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </Menu>
              </DropdownMenu>
            )}
            {look && alignment && Aligned && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <IconButton label={alignment.label}>
                    <Aligned />
                  </IconButton>
                </DropdownMenuTrigger>
                <Menu onClosed={focus}>
                  <DropdownMenuRadioGroup
                    value={alignment.chosen}
                    onValueChange={(next) => look.onChoose(alignment.name, next)}
                  >
                    {alignment.options.map((option) => {
                      const Icon = ALIGN[option.value]!;
                      return (
                        <DropdownMenuRadioItem key={option.value} value={option.value}>
                          <Icon /> {option.label}
                        </DropdownMenuRadioItem>
                      );
                    })}
                  </DropdownMenuRadioGroup>
                </Menu>
              </DropdownMenu>
            )}
            {look && size && (
              <>
                {(format || alignment) && <Separator orientation="vertical" className="mx-0.5 h-5!" />}
                {/* Not `disabled`: keyboard users would lose the focus on reaching the end. */}
                <IconButton
                  label="Smaller"
                  aria-disabled={!smaller}
                  className="aria-disabled:opacity-40"
                  onClick={() => smaller && look.onChoose(size.name, smaller.value)}
                >
                  <AArrowDown />
                </IconButton>
                <IconButton
                  label="Larger"
                  aria-disabled={!larger}
                  className="aria-disabled:opacity-40"
                  onClick={() => larger && look.onChoose(size.name, larger.value)}
                >
                  <AArrowUp />
                </IconButton>
                <Separator orientation="vertical" className="mx-0.5 h-5!" />
              </>
            )}
            {languages && (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <IconButton label="Translate">
                    <Languages />
                  </IconButton>
                </DropdownMenuTrigger>
                <Menu onClosed={focus}>
                  <DropdownMenuLabel>Write this text in</DropdownMenuLabel>
                  <DropdownMenuRadioGroup value={language} onValueChange={onLanguage}>
                    {languages.map(({ code, label, note }) => (
                      <DropdownMenuRadioItem key={code} value={code}>
                        {label} <Note>{note}</Note>
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </Menu>
              </DropdownMenu>
            )}
            {format ? (
              <DropdownMenu modal={false}>
                <DropdownMenuTrigger asChild>
                  <IconButton label="More options">
                    <Ellipsis />
                  </IconButton>
                </DropdownMenuTrigger>
                <Menu onClosed={focus}>
                  <DropdownMenuCheckboxItem checked={!!marks.underline} onSelect={() => toggle("underline")}>
                    <Underline /> Underline
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem checked={!!marks.strike} onSelect={() => toggle("strike")}>
                    <Strikethrough /> Strikethrough
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    inset
                    disabled={typeof value === "string"}
                    onSelect={() => onChange(unformat(value, target))}
                  >
                    <RemoveFormatting /> Remove formatting
                  </DropdownMenuItem>
                  <DropdownMenuItem inset onSelect={onDone}>
                    <PanelRight /> Edit in the panel
                  </DropdownMenuItem>
                </Menu>
              </DropdownMenu>
            ) : (
              <IconButton label="Edit in the panel" onClick={onDone}>
                <PanelRight />
              </IconButton>
            )}
          </>
        )}
      </div>
    </>
  );
}

const Menu = ({ onClosed, children }: { onClosed: () => void; children: React.ReactNode }) => (
  <DropdownMenuContent
    data-keep-writing
    align="start"
    onCloseAutoFocus={(event) => {
      event.preventDefault();
      // The option may have taken the focus elsewhere.
      if (document.activeElement === document.body) onClosed();
    }}
  >
    {children}
  </DropdownMenuContent>
);

interface LinkFormProps {
  initial?: string;
  links: { value: string; label: string }[];
  /** With `undefined` it is removed, and with `null` nothing changes. */
  onClose: (link: string | undefined | null) => void;
}

function LinkForm({ initial = "", links, onClose }: LinkFormProps) {
  const [text, setText] = useState(initial);
  const [wrong, setWrong] = useState(false);
  const [list, problem] = [useId(), useId()];
  function apply() {
    const link = toLink(text);
    if (link || !text.trim()) onClose(link);
    else setWrong(true);
  }
  return (
    <form
      className="flex items-center gap-0.5"
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
      onKeyDown={(event) => event.key === "Escape" && onClose(null)}
    >
      <Input
        autoFocus
        aria-label="Link address"
        aria-invalid={wrong}
        aria-describedby={wrong ? problem : undefined}
        placeholder={LINK_HINT}
        className="h-9 w-62"
        value={text}
        list={list}
        autoCapitalize="none"
        spellCheck={false}
        onChange={(event) => {
          setText(event.currentTarget.value);
          setWrong(false);
        }}
      />
      <LinkList id={list} links={links} />
      <IconButton label="Apply link" type="submit">
        <Check />
      </IconButton>
      {initial && (
        <IconButton label="Remove link" type="button" onClick={() => onClose(undefined)}>
          <Unlink />
        </IconButton>
      )}
      {wrong && (
        <p
          id={problem}
          role="alert"
          className="absolute top-full left-0 mt-1.5 rounded-md border bg-card px-2.5 py-1.5 text-sm text-destructive shadow-md"
        >
          {explainIssue("invalid_link")}
        </p>
      )}
    </form>
  );
}

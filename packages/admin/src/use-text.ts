import { type Range, retype } from "@inkrivet/editor";
import { type Level, type RichText, plainText, toHtml } from "@inkrivet/sdk/schema";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

/** Of a character, from the start of the text. */
function rangeIn(element: HTMLElement): Range | undefined {
  const selection = element.ownerDocument.getSelection();
  if (!selection?.rangeCount) return undefined;
  const range = selection.getRangeAt(0);
  if (!element.contains(range.startContainer) || !element.contains(range.endContainer)) return undefined;
  const before = range.cloneRange();
  before.selectNodeContents(element);
  before.setEnd(range.startContainer, range.startOffset);
  const from = before.toString().length;
  return { from, to: from + range.toString().length };
}

function selectIn(element: HTMLElement, { from, to }: Range) {
  const view = element.ownerDocument;
  const texts = view.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = view.createRange();
  range.selectNodeContents(element);
  range.collapse(false);
  let start = 0;
  let placed = false;
  while (texts.nextNode()) {
    const text = texts.currentNode as Text;
    const end = start + text.length;
    if (!placed && from <= end) {
      range.setStart(text, from - start);
      placed = true;
    }
    if (placed && to <= end) {
      range.setEnd(text, to - start);
      break;
    }
    start = end;
  }
  const selection = view.getSelection();
  selection?.removeAllRanges();
  selection?.addRange(range);
}

/** Puts the cursor where the page was pressed. */
function pointIn(element: HTMLElement, { x, y }: { x: number; y: number }) {
  const view = element.ownerDocument;
  const found = view.caretPositionFromPoint?.(x, y);
  // Safari only has the other one.
  const range = found ? undefined : view.caretRangeFromPoint?.(x, y);
  const [node, offset] = found ? [found.offsetNode, found.offset] : [range?.startContainer, range?.startOffset];
  if (node && offset !== undefined && element.contains(node)) view.getSelection()?.collapse(node, offset);
}

interface TextOptions {
  view: Document;
  blockId: string;
  field: string;
  at?: { x: number; y: number };
  value: RichText;
  /** What shows, faded, while there is nothing written. */
  placeholder?: RichText;
  levels: readonly Level[];
  /** Without it, what is pasted ends up in a single line. */
  lines: boolean;
  onChange: (value: RichText, options?: { typing?: boolean }) => void;
  onKeyDown: (event: KeyboardEvent) => void;
  /** Brings it into view, when it was not pressed there. */
  reveal: (element: Element) => void;
}

/**
 * Writes a text on the page itself. The value rules: the browser only says which words there
 * are, and the page is drawn again if it left something different from what gets published.
 */
export function useText({
  view,
  blockId,
  field,
  at,
  value,
  placeholder,
  levels,
  lines,
  onChange,
  onKeyDown,
  reveal,
}: TextOptions) {
  const [range, setRange] = useState<Range>({ from: 0, to: 0 });
  const [box, setBox] = useState<{ top: number; bottom: number; left: number; right: number }>();
  /** The last one inside the text, which it recovers when the focus comes back. */
  const last = useRef(range);

  const find = () =>
    view.querySelector<HTMLElement>(
      `[data-cms-block="${CSS.escape(blockId)}"] [data-cms-field="${CSS.escape(field)}"]`,
    );

  function draw(value: RichText) {
    let element = find();
    if (!element) return;
    const focused = view.activeElement === element;
    // Without something after it, the last line would not show while it is empty.
    const html = toHtml(value) + (plainText(value).endsWith("\n") ? "<br>" : "");
    const tag = levels.length ? `h${(typeof value !== "string" && value.level) || levels[0]}` : element.localName;
    const same = element.localName === tag && element.innerHTML === html;
    if (element.localName !== tag) {
      const next = view.createElement(tag);
      for (const { name, value } of element.attributes) next.setAttribute(name, value);
      element.replaceWith(next);
      element = next;
    }
    if (element.innerHTML !== html) element.innerHTML = html;
    // Only the words: neither the browser's bold nor what is pasted with format.
    element.setAttribute("contenteditable", "plaintext-only");
    element.setAttribute("role", "textbox");
    if (placeholder) element.setAttribute("aria-placeholder", plainText(placeholder));
    if (!same && focused) {
      element.focus({ preventScroll: true });
      selectIn(element, last.current);
    }
  }

  function select(range: Range) {
    last.current = range;
    setRange(range);
  }

  /** In the place of what is selected. */
  function insert(added: string) {
    const [text, { from, to }] = [plainText(value), last.current];
    const end = from + added.length;
    const next = retype(value, text.slice(0, from) + added + text.slice(to), end);
    select({ from: end, to: end });
    onChange(next, { typing: true });
    draw(next);
  }

  function focus() {
    const element = find();
    if (!element?.isContentEditable) return;
    view.defaultView?.focus();
    element.focus({ preventScroll: true });
    selectIn(element, last.current);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: also when undoing, and when the page is loaded again
  useLayoutEffect(() => draw(value), [view, value]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` changes with the text
  useEffect(() => {
    const started = last.current.to > 0;
    // Loaded again in the middle of writing, the cursor goes back only if it was there.
    if (!started || document.activeElement === view.defaultView?.frameElement) {
      if (!started) {
        const end = plainText(value).length;
        last.current = { from: end, to: end };
      }
      focus();
      const element = find();
      if (!started && element) {
        if (at) pointIn(element, at);
        else reveal(element);
      }
    }
    return () => {
      const element = find();
      element?.removeAttribute("contenteditable");
      element?.removeAttribute("role");
      element?.removeAttribute("aria-placeholder");
      // Left without words, the page shows the others again.
      if (element && placeholder && !element.textContent) element.innerHTML = toHtml(placeholder);
      view.getSelection()?.removeAllRanges();
    };
  }, [view]);

  useEffect(() => {
    const element = find();
    if (!element) return;
    function onInput(event: Event) {
      // Halfway through an accent or a character of another script, the browser is in charge.
      if ((event as InputEvent).isComposing) return;
      const element = find();
      if (!element) return;
      const now = rangeIn(element);
      if (now) select(now);
      const next = retype(value, element.textContent ?? "", now?.to);
      onChange(next, { typing: true });
      draw(next);
    }
    /** The browser would decide how to write its line breaks. */
    function onPaste(event: ClipboardEvent) {
      event.preventDefault();
      const text = event.clipboardData?.getData("text/plain").replace(/\r\n?/g, "\n") ?? "";
      if (text) insert(lines ? text : text.trim().replace(/\s*\n\s*/g, " "));
    }
    function onSelection() {
      const element = find();
      const now = element && rangeIn(element);
      if (now && (now.from !== last.current.from || now.to !== last.current.to)) select(now);
    }
    element.addEventListener("input", onInput);
    element.addEventListener("compositionend", onInput);
    element.addEventListener("keydown", onKeyDown);
    element.addEventListener("paste", onPaste);
    view.addEventListener("selectionchange", onSelection);
    return () => {
      element.removeEventListener("input", onInput);
      element.removeEventListener("compositionend", onInput);
      element.removeEventListener("keydown", onKeyDown);
      element.removeEventListener("paste", onPaste);
      view.removeEventListener("selectionchange", onSelection);
    };
  });

  // biome-ignore lint/correctness/useExhaustiveDependencies: another level is another element
  useEffect(() => {
    const element = find();
    if (!element) return setBox(undefined);
    const measure = () => {
      const { top, bottom, left, right } = element.getBoundingClientRect();
      // As wide as its words, which may take less than their place.
      const words = view.createRange();
      words.selectNodeContents(element);
      const tight = words.getBoundingClientRect();
      setBox({ top, bottom, ...(tight.width ? { left: tight.left, right: tight.right } : { left, right }) });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(view.body);
    observer.observe(element);
    view.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      view.removeEventListener("scroll", measure);
    };
  }, [view, value]);

  return { range, box, focus, insert };
}

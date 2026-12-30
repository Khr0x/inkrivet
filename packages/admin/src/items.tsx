import { Button } from "@inkrivet/ui/components/button";
import { FieldDescription, FieldError, FieldLegend, FieldSet } from "@inkrivet/ui/components/field";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { IconButton } from "./icon-button.tsx";

/** What gets the focus when arriving at a field. */
export const CONTROLS = "input, textarea, button";

interface ItemsProps<Item> {
  path: string;
  label: string;
  error?: string;
  notice?: string;
  items: readonly Item[];
  max: number;
  addLabel: string;
  create: () => Item;
  onChange: (items: Item[]) => void;
  /** What tells one item apart from another when moving it. Without it, its position. */
  keyOf?: (item: Item) => string;
  /** Another way of adding, for several at once. */
  adding?: (add: (items: Item[]) => void) => ReactNode;
  children: (item: Item, path: string) => ReactNode;
}

/** Items that are added, sorted and removed. */
export function Items<Item>(props: ItemsProps<Item>) {
  const { path, label, error, notice, items, max, addLabel, create, onChange, keyOf, adding, children } = props;
  const root = useRef<HTMLFieldSetElement>(null);
  const [announcement, announce] = useState("");

  function replace(next: Item[], focus: number, message: string) {
    // Already drawn, to focus it before the next key.
    flushSync(() => {
      onChange(next);
      announce(message);
    });
    // The button pressed may disappear: the focus moves to the item that changed.
    const target = root.current?.querySelectorAll<HTMLElement>("[data-item]")[focus];
    (target?.querySelector<HTMLElement>(CONTROLS) ?? root.current)?.focus();
  }
  function move(from: number, to: number) {
    const next = [...items];
    next.splice(to, 0, ...next.splice(from, 1));
    replace(next, to, `Moved to position ${to + 1} of ${items.length}`);
  }

  return (
    <FieldSet ref={root} tabIndex={-1} data-field={path} className="min-w-0 gap-3 outline-none">
      <FieldLegend variant="label" className="mb-1.5">
        {label}
      </FieldLegend>
      {error ? <FieldError>{error}</FieldError> : notice && <FieldDescription>{notice}</FieldDescription>}
      {items.map((item, index) => (
        <div
          key={keyOf?.(item) ?? index}
          data-item
          role="group"
          aria-label={`${index + 1} of ${items.length}`}
          className="grid gap-4 rounded-lg border p-3"
        >
          {children(item, `${path}.${index}`)}
          <div className="-mx-2 -mb-2 flex border-t pt-2">
            <IconButton label="Move up" disabled={index === 0} onClick={() => move(index, index - 1)}>
              <ArrowUp />
            </IconButton>
            <IconButton label="Move down" disabled={index === items.length - 1} onClick={() => move(index, index + 1)}>
              <ArrowDown />
            </IconButton>
            <Button
              variant="ghost"
              className="ml-auto"
              onClick={() =>
                replace(items.toSpliced(index, 1), Math.min(index, items.length - 2), "Removed. You can undo it")
              }
            >
              <Trash2 /> Remove
            </Button>
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        {adding?.((added) => replace([...items, ...added], items.length, `Added: ${added.length}`))}
        <Button
          variant="outline"
          disabled={items.length >= max}
          onClick={() => replace([...items, create()], items.length, "Added")}
        >
          <Plus /> {addLabel}
        </Button>
      </div>
      <span role="status" className="sr-only">
        {announcement}
      </span>
    </FieldSet>
  );
}

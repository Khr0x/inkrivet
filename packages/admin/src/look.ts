import type { Document, Manifest } from "@inkrivet/client/studio";
import { AREAS, type Area, type Piece, areaOf, styleAttribute } from "@inkrivet/sdk/schema";
import { isAlignment } from "./align.ts";
import { type FieldDefinition, type Page, definitionOf, firstOption, rowOf, tabOf } from "./describe.ts";

type Fields = Record<string, FieldDefinition>;

/** What has a look of its own on the page: a section, something inside its columns, the header or the footer. */
export type Owner = { area: Area } | { blockId: string; pieceId?: string };

/** The styles of an owner, by the name each one has on the page. */
export interface Look {
  owner: Owner;
  fields: Fields;
  values: Record<string, unknown>;
  onChoose: (name: string, value: string) => void;
}

/** Changes only when some style does, and not with every letter of its texts. */
export const lookKey = ({ fields, values }: Look) =>
  Object.keys(fields)
    .filter((name) => tabOf(fields[name]!) === "style")
    .map((name) => values[name])
    .join();

/** The header and the footer of the site, and not those a section may have. */
const areaSelector = (area: Area) => `${area}:not(main *, [data-cms-block], [data-cms-block] *)`;

export const selectorOf = (owner: Owner) =>
  "area" in owner
    ? areaSelector(owner.area)
    : `[data-cms-block="${CSS.escape(owner.blockId)}"]${owner.pieceId ? ` [data-cms-piece="${CSS.escape(owner.pieceId)}"]` : ""}`;

/** The header or the footer that was pressed. */
export const areaAt = (target: Element) => AREAS.find((area) => target.closest(areaSelector(area)));

/** The element that shows that style, which the site writes as an attribute. Not the one of something inside. */
export function carrierOf(owner: Element, style: string): HTMLElement | undefined {
  const attribute = styleAttribute(style);
  const piece = owner.closest("[data-cms-piece]");
  return [owner, ...owner.querySelectorAll(`[${attribute}]`)].find(
    (element) => element.hasAttribute(attribute) && element.closest("[data-cms-piece]") === piece,
  ) as HTMLElement | undefined;
}

function write(element: Element | undefined, style: string, value: string) {
  const attribute = styleAttribute(style);
  if (element?.hasAttribute(attribute) && element.getAttribute(attribute) !== value)
    element.setAttribute(attribute, value);
}

/** What is chosen for a style, or how it looks without choosing. */
export const chosenOf = ({ rule }: FieldDefinition, value: unknown) => String(value ?? firstOption(rule) ?? "");

/** The options of how the whole site looks, or only of its header or its footer. */
export function siteStyles(manifest: Manifest, area?: Area): Fields {
  return Object.fromEntries(Object.entries(manifest.style ?? {}).filter(([name]) => areaOf(name).area === area));
}

/** Leaves the page looking like the document, without waiting for the server. */
export function paint(view: globalThis.Document, manifest: Manifest, style: Document["style"], page: Page) {
  const find = (owner: Owner) => view.querySelector(selectorOf(owner));
  for (const [field, definition] of Object.entries(manifest.style ?? {})) {
    const { area, name } = areaOf(field);
    const owner = area && find({ area });
    write(
      area ? (owner && carrierOf(owner, name)) || undefined : view.documentElement,
      name,
      chosenOf(definition, style?.[field]),
    );
  }
  function dress(owner: Owner, fields: Fields | undefined, props: Record<string, unknown>) {
    const element = find(owner);
    if (!element) return;
    for (const [name, definition] of Object.entries(fields ?? {}))
      if (tabOf(definition) === "style") write(carrierOf(element, name), name, chosenOf(definition, props[name]));
  }
  for (const block of page.blocks) {
    dress({ blockId: block.id }, definitionOf(manifest, block)?.fields, block.props);
    const row = rowOf(manifest, block);
    for (const piece of row?.columns.flatMap(({ pieces }): Piece[] => pieces) ?? [])
      dress(
        { blockId: block.id, pieceId: piece.id },
        row!.definitions.find(({ type }) => type === piece.type)?.fields as Fields | undefined,
        piece.props,
      );
  }
}

export interface Step {
  value: string;
  label: string;
  /** In pixels of the page. */
  size: number;
}

/** What can be dragged from one size to another. */
export interface Scale {
  /** The style that changes it. */
  name: string;
  label: string;
  /** From the smallest to the largest. */
  steps: Step[];
  /** Position in `steps` of the one chosen. */
  current: number;
}

/** With fewer it is not a matter of size, such as a background that also brings its own space. */
const MIN_STEPS = 3;

/**
 * The styles that decide some sizes of `inside`, found by trying each option on the page: only
 * the site knows what they mean. Nothing is drawn meanwhile. One for each size that `read` gives.
 */
export function scalesOf(
  owner: Element,
  fields: Fields,
  values: Record<string, unknown>,
  inside: Element,
  read: () => number[],
): (Scale | undefined)[] {
  const best: (Scale | undefined)[] = read().map(() => undefined);
  for (const [name, definition] of Object.entries(fields)) {
    const { rule, label } = definition;
    if (rule.kind !== "select" || !rule.style || rule.options.length < MIN_STEPS) continue;
    const carrier = carrierOf(owner, name);
    if (!carrier?.contains(inside)) continue;
    const attribute = styleAttribute(name);
    const before = carrier.getAttribute(attribute)!;
    const chosen = chosenOf(definition, values[name]);
    // The chosen one goes first, to stay among those that measure the same.
    const options = [...rule.options].sort((a, b) => Number(b.value === chosen) - Number(a.value === chosen));
    const tried = options.map((option) => {
      carrier.setAttribute(attribute, option.value);
      return { ...option, sizes: read() };
    });
    carrier.setAttribute(attribute, before);
    // One the site no longer has is not a size to start from.
    if (tried[0]!.value !== chosen) continue;
    for (const i of best.keys()) {
      const steps: Step[] = [];
      for (const { value, label, sizes } of tried)
        if (!steps.some(({ size }) => Math.abs(size - sizes[i]!) < 0.5)) steps.push({ value, label, size: sizes[i]! });
      if (steps.length < Math.max(MIN_STEPS, (best[i]?.steps.length ?? 0) + 1)) continue;
      steps.sort((a, b) => a.size - b.size);
      best[i] = { name, label, steps, current: steps.findIndex(({ value }) => value === chosen) };
    }
  }
  return best;
}

/** The step closest to a size. */
export const nearest = ({ steps }: Scale, size: number) =>
  steps.reduce((best, step) => (Math.abs(step.size - size) < Math.abs(best.size - size) ? step : best));

/** The style that aligns a text of the page, if the site lets choose it, and what is chosen. */
export function alignmentOf(view: globalThis.Document, field: string, { owner, fields, values }: Look) {
  const element = view.querySelector(selectorOf(owner));
  const text = element?.querySelector(`[data-cms-field="${CSS.escape(field)}"]`);
  if (!element || !text) return;
  for (const [name, definition] of Object.entries(fields)) {
    const { rule, label } = definition;
    if (rule.kind !== "select" || !rule.style || !isAlignment(rule.options)) continue;
    if (!carrierOf(element, name)?.contains(text)) continue;
    return { name, label, options: rule.options, chosen: chosenOf(definition, values[name]) };
  }
}

/** Shows a style on the page while it is being dragged. */
export function tryOn(view: globalThis.Document, owner: Owner, name: string, value: string) {
  const element = view.querySelector(selectorOf(owner));
  if (element) write(carrierOf(element, name), name, value);
}

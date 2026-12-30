import type { Manifest } from "@inkrivet/client/studio";
import { isMissing } from "@inkrivet/editor";
import { type Page, locate, wordsAt } from "./describe.ts";

/** There are only words there, and they can be written right on the page. A button would take the spaces for itself. */
export const onlyWords = (element: Element) => !element.childElementCount && !element.closest("button");

/** What the page calls a text, and the section it is in. */
export const placeOf = (element: HTMLElement) => ({
  blockId: element.closest<HTMLElement>("[data-cms-block]")?.dataset.cmsBlock ?? "",
  field: element.dataset.cmsField ?? "",
});

/** What a blank text is, so that it can be seen and pressed. Those inside columns have their own. */
export function markHints(view: Document, manifest: Manifest, page: Page, shown: boolean) {
  for (const element of view.querySelectorAll<HTMLElement>("[data-cms-block] [data-cms-field]")) {
    const { blockId, field } = placeOf(element);
    const block = page.blocks.find(({ id }) => id === blockId);
    const { definition, piece } = block ? locate(manifest, block, field) : {};
    if (shown && !piece && definition?.rule.kind === "text") element.dataset.cmsHint = definition.label;
    else delete element.dataset.cmsHint;
  }
}

/** Marks the texts of the page that still show in the main language, among those that can be written on it. */
export function markMissing(view: Document, manifest: Manifest, page: Page, language: string) {
  for (const element of view.querySelectorAll<HTMLElement>("[data-cms-block] [data-cms-field]")) {
    const { blockId, field } = placeOf(element);
    const block = page.blocks.find(({ id }) => id === blockId);
    const { path, definition, value } = block ? locate(manifest, block, field) : {};
    const rule = definition?.rule;
    const missing =
      !!(block && path && definition) &&
      rule?.kind === "text" &&
      (!!rule.format || onlyWords(element)) &&
      isMissing({ field: definition, value, word: wordsAt(block, path, language) });
    element.toggleAttribute("data-cms-missing", missing);
  }
}

/** Those that are left, from the one being written on, and then from the start of the page. */
export function missingAfter(view: Document): HTMLElement[] {
  const all = [...view.querySelectorAll<HTMLElement>("[data-cms-missing], [contenteditable]")];
  const at = all.findIndex((element) => element.hasAttribute("contenteditable"));
  return [...all.slice(at + 1), ...all.slice(0, Math.max(at, 0))].filter((element) => element.checkVisibility());
}

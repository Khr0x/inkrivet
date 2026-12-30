import type { Document, Manifest } from "@inkrivet/client/studio";
import { type RichText, plainText } from "@inkrivet/sdk/schema";
import { type Block, equal, linkId } from "./document.ts";
import { type Original, isBlank, originals } from "./translations.ts";

/**
 * Where a section says something else since `before`, and its translation is still the same: it may no
 * longer say what the original does. When a list is sorted, both change places, and that does not count.
 */
export function outdatedIn(manifest: Manifest, before: Block | undefined, block: Block, language: string): Original[] {
  const known = manifest.blocks.find(({ type, version }) => type === block.type && version === block.version);
  if (!known || !before || before.type !== block.type || before === block) return [];
  const keyOf = ({ path, option }: Original) => `${path} ${option ?? ""}`;
  const old = new Map(originals(known.fields, before.props, language).map((text) => [keyOf(text), text]));
  return originals(known.fields, block.props, language).filter((text) => {
    const was = old.get(keyOf(text));
    if (!was || text.field.rule.kind !== "text" || isBlank(text.word)) return false;
    const [said, says] = [was, text].map(({ value }) => plainText(value as RichText).trim());
    return said !== says && equal(was.word, text.word);
  });
}

/** How many texts of the site may be like that since it was last published, without the hidden ones. */
export function countOutdated(
  before: Document | null | undefined,
  after: Document,
  manifest: Manifest,
  language: string,
) {
  if (!before) return 0;
  let count = 0;
  /** The same, of the texts outside the sections. */
  const compare = (said?: string, says?: string, word?: string, now?: string) => {
    if (now?.trim() && word === now && said !== undefined && said !== says) count++;
  };
  for (const page of after.pages) {
    const old = before.pages.find(({ id }) => id === page.id);
    if (!old || page.hidden) continue;
    const [was, is] = [old, page].map(({ translations }) => translations?.[language]);
    compare(old.seo.title, page.seo.title, was?.title, is?.title);
    compare(old.seo.description, page.seo.description, was?.description, is?.description);
    for (const block of page.blocks) {
      if (!block.visible) continue;
      const known = old.blocks.find(({ id }) => id === block.id);
      count += outdatedIn(manifest, known, block, language).length;
    }
  }
  for (const link of after.globals.navigation) {
    const old = before.globals.navigation.find((other) => linkId(other) === linkId(link));
    compare(old?.label, link.label, old?.translations?.[language], link.translations?.[language]);
  }
  const [was, is] = [before, after].map(({ globals }) => globals);
  compare(was!.footer, is!.footer, was!.translations?.[language]?.footer, is!.translations?.[language]?.footer);
  return count;
}

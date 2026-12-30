import type { PublicImage, PublicPage } from "@inkrivet/client";
import { type Area, type Site, areaOf, styleAttribute } from "@inkrivet/sdk";
import type { AstroComponentFactory } from "astro/runtime/server/index.js";

export type { PublicPage } from "@inkrivet/client";

/** What each component receives besides its props. */
export interface RenderContext {
  /** Of the section. On the public site only `Form.astro` uses it. */
  id: string;
  /** The one of the page, such as `es`. */
  language: string;
  /** Nothing is submitted in the preview. */
  preview: boolean;
  /** URL and dimensions of an image. Fails if the block did not declare it as `media`. */
  media(id: string): PublicImage;
  /** Attributes the preview needs for selecting. There are none on the public site. */
  blockAttrs(): Record<string, string>;
  fieldAttrs(field: string): Record<string, string>;
  /** The one for something inside a column. */
  piece(id: string): RenderContext;
}

export interface Registry<S extends Site = Site> {
  site: S;
  /** One component per block type. Receives `value` and `ctx`. */
  blocks: Record<S["blocks"][number]["type"], AstroComponentFactory>;
  /** Complete HTML document. Receives `page` and the blocks in its `slot`. */
  layouts: Record<S["layouts"][number], AstroComponentFactory>;
}

/** Pairs the blocks with their components. TypeScript complains if one is missing. */
export const defineRegistry = <S extends Site>(site: S, components: Omit<Registry<S>, "site">): Registry<S> => ({
  site,
  ...components,
});

/**
 * How the whole site looks, as attributes for `<html>`: `data-palette="forest"`. The styles of
 * the site say what each one means, and the panel changes them on the canvas right away. Those
 * of the header and the footer go on them: `<header {...styleAttrs(page.style, "header")}>`.
 */
export const styleAttrs = (style: PublicPage["style"], area?: Area) =>
  Object.fromEntries(
    Object.entries(style)
      .map(([style, value]) => ({ ...areaOf(style), value }))
      .filter((own) => own.area === area)
      .map(({ name, value }) => [styleAttribute(name), value]),
  );

export function publicContext(page: PublicPage, id: string): RenderContext {
  const context: RenderContext = {
    id,
    language: page.language,
    preview: false,
    media(id) {
      const image = page.media[id];
      if (!image) throw new Error(`image ${id} does not come with page ${page.path}`);
      return image;
    },
    blockAttrs: () => ({}),
    fieldAttrs: () => ({}),
    piece: () => context,
  };
  return context;
}

const NO_IMAGE: PublicImage = {
  url: `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 10"><path fill="#c9c9c4" d="M0 0h16v10H0z"/></svg>')}`,
  width: 1600,
  height: 1000,
};

/** The one for the draft: marks what can be selected and tolerates a missing image. */
export function previewContext(page: PublicPage, blockId: string): RenderContext {
  const context: RenderContext = {
    id: blockId,
    language: page.language,
    preview: true,
    media: (id) => page.media[id] ?? NO_IMAGE,
    blockAttrs: () => ({ "data-cms-block": blockId }),
    fieldAttrs: (field) => ({ "data-cms-field": field }),
    // By its ID and not its position, which changes in the panel before it does here.
    piece: (id) => ({
      ...context,
      blockAttrs: () => ({}),
      fieldAttrs: (field) => ({ "data-cms-field": `${id}.${field}` }),
    }),
  };
  return context;
}

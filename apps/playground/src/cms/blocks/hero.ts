import { type PropsOf, defineBlock, link, media, richText, style, text } from "@inkrivet/sdk";
import { titleSize } from "./look.ts";

export const hero = defineBlock({
  type: "hero",
  version: 1,
  label: "Hero",
  fields: {
    eyebrow: text({ label: "Eyebrow", max: 60 }),
    title: richText({ label: "Title", max: 100, required: true, levels: [1, 2, 3] }),
    description: richText({ label: "Description", max: 280 }),
    imageId: media({ label: "Background image", required: true }),
    imageAlt: text({ label: "Alternative text", max: 160, required: true }),
    ctaLabel: text({ label: "Main button", max: 40, required: true }),
    ctaHref: link({ label: "Link", required: true }),
    align: style({ label: "Alignment", options: { left: "Left", center: "Center" } }),
    titleSize,
  },
});

export type HeroProps = PropsOf<typeof hero>;

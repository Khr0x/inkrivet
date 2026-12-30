import { type PropsOf, anchor, defineBlock, link, media, richText, style, text } from "@inkrivet/sdk";
import { align, corners, descriptionSize, focus, look, titleSize, tones } from "../look.ts";

export const showcase = defineBlock({
  type: "showcase",
  version: 1,
  label: "Image and text",
  fields: {
    anchor: anchor({ label: "Anchor" }),
    title: richText({ label: "Title", max: 100, required: true, levels: [2, 3], colors: tones }),
    description: richText({ label: "Description", max: 500, colors: tones }),
    linkLabel: text({ label: "Button", max: 30 }),
    linkHref: link({ label: "Button link" }),
    imageId: media({ label: "Image", required: true }),
    imageAlt: text({ label: "Alternative text", max: 200, required: true }),
    ...look("ink"),
    align,
    titleSize,
    descriptionSize,
    shape: style({
      label: "Image shape",
      options: { original: "Original", wide: "Wide", square: "Square", tall: "Tall" },
    }),
    focus,
    corners,
    side: style({ label: "Image side", options: { right: "Right", left: "Left" } }),
  },
});

export type ShowcaseProps = PropsOf<typeof showcase>;

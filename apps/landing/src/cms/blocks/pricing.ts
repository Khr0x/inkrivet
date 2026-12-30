import { type PropsOf, anchor, defineBlock, integer, link, list, richText, style, text } from "@inkrivet/sdk";
import { align, descriptionSize, look, titleSize, tones } from "../look.ts";

export const pricing = defineBlock({
  type: "pricing",
  version: 1,
  label: "Pricing",
  fields: {
    anchor: anchor({ label: "Anchor" }),
    title: richText({ label: "Title", max: 100, required: true, levels: [1, 2], colors: tones }),
    description: richText({ label: "Description", max: 240, colors: tones }),
    plans: list({
      label: "Plans",
      max: 4,
      required: true,
      of: {
        name: text({ label: "Name", max: 30, required: true }),
        priceMinor: integer({ label: "Dollars a month", min: 0, max: 1_000_000, decimals: 2 }),
        description: text({ label: "Who it is for", max: 100 }),
        includes: text({ label: "Includes, one per line", max: 400 }),
        ctaLabel: text({ label: "Button", max: 30, required: true }),
        ctaHref: link({ label: "Link", required: true }),
        highlight: style({ label: "Highlight", options: { no: "No", yes: "Yes" } }),
      },
    }),
    ...look("mist"),
    align,
    titleSize,
    descriptionSize,
  },
});

export type PricingProps = PropsOf<typeof pricing>;

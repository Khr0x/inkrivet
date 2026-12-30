import { type PropsOf, defineBlock, link, list, richText, select, style, text } from "@inkrivet/sdk";
import { align, descriptionSize, look, titleSize, tones } from "../look.ts";

export const hero = defineBlock({
  type: "hero",
  version: 1,
  label: "Hero",
  fields: {
    title: richText({ label: "Title", max: 80, required: true, levels: [1, 2], colors: tones }),
    description: richText({ label: "Description", max: 240, colors: tones }),
    ctaLabel: text({ label: "Main button", max: 30, required: true }),
    ctaHref: link({ label: "Main button link", required: true }),
    moreLabel: text({ label: "Second button", max: 30 }),
    moreHref: link({ label: "Second button link" }),
    jobs: list({
      label: "Jobs on the board",
      max: 8,
      of: {
        name: text({ label: "Name", max: 40, required: true }),
        every: select({
          label: "Runs every",
          options: { minute: "Minute", quarter: "15 minutes", hour: "Hour", day: "Day" },
        }),
        health: select({ label: "Lately", options: { fine: "All fine", retried: "One needed a retry" } }),
      },
    }),
    caption: text({ label: "Below the board", max: 160 }),
    ...look("cobalt"),
    align,
    titleSize,
    descriptionSize,
    motion: style({ label: "Board", options: { moving: "Moving", still: "Still" } }),
  },
});

export type HeroProps = PropsOf<typeof hero>;

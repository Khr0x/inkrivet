import { type PropsOf, anchor, defineBlock, list, richText, select, style, text } from "@inkrivet/sdk";
import { align, look, titleSize, tones } from "../look.ts";

export const features = defineBlock({
  type: "features",
  version: 1,
  label: "Features",
  fields: {
    anchor: anchor({ label: "Anchor" }),
    title: richText({ label: "Title", max: 100, required: true, levels: [2, 3], colors: tones }),
    items: list({
      label: "Features",
      max: 8,
      required: true,
      of: {
        title: text({ label: "Title", max: 60, required: true }),
        description: text({ label: "Description", max: 240 }),
        drawing: select({
          label: "Drawing",
          options: {
            retry: "Retries",
            queue: "One after another",
            alert: "One stands out",
            logs: "Lines",
            none: "None",
          },
        }),
      },
    }),
    ...look("mist"),
    align,
    titleSize,
    tiles: style({ label: "Tiles", options: { color: "Color", plain: "Plain" } }),
  },
});

export type FeaturesProps = PropsOf<typeof features>;

import { type PropsOf, anchor, defineBlock, entries, richText, style } from "@inkrivet/sdk";
import { blog } from "../collections.ts";
import { align, descriptionSize, look, titleSize, tones } from "../look.ts";

export const posts = defineBlock({
  type: "posts",
  version: 1,
  label: "Blog posts",
  fields: {
    anchor: anchor({ label: "Anchor" }),
    title: richText({ label: "Title", max: 100, required: true, levels: [2, 1], colors: tones }),
    description: richText({ label: "Description", max: 240, colors: tones }),
    posts: entries({ label: "How many posts", of: blog }),
    ...look("white"),
    align,
    titleSize,
    descriptionSize,
    layout: style({ label: "Layout", options: { cards: "Cards", list: "List" } }),
  },
});

export type PostsProps = PropsOf<typeof posts>;

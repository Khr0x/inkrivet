import { type PropsOf, date, defineBlock, media, richText, text } from "@inkrivet/sdk";
import { align, corners, focus, look, titleSize, tones } from "../look.ts";

/** The first section of each post, and what the listings show of it. */
export const post = defineBlock({
  type: "post",
  version: 1,
  label: "Post",
  fields: {
    title: richText({ label: "Title", max: 100, required: true, levels: [1], colors: tones }),
    summary: text({ label: "Summary", max: 240, required: true }),
    date: date({ label: "Date", required: true }),
    author: text({ label: "Author", max: 60 }),
    cover: media({ label: "Cover" }),
    coverAlt: text({ label: "Alternative text of the cover", max: 200 }),
    ...look("mist"),
    align,
    titleSize,
    focus,
    corners,
  },
});

export type PostProps = PropsOf<typeof post>;

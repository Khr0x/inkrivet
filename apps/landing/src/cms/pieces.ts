import { type PropsOf, definePiece, link, list, media, richText, style, text, video } from "@inkrivet/sdk";
import { align, corners, focus, grounds, icons, inner, sizes, tones, width } from "./look.ts";

/** What can go inside a column. Its look is chosen among these options, which always fit the site. */
export const pieces = {
  heading: definePiece({
    label: "Heading",
    fields: {
      text: richText({ label: "Heading", max: 120, required: true, levels: [2, 3], colors: tones }),
      size: style({
        label: "Size",
        options: { large: "LG", small: "SM", medium: "MD", huge: "XL", giant: "2XL" },
      }),
      color: style({ label: "Color", options: { text: "Default", soft: "Soft", accent: "Accent" } }),
      align,
    },
  }),
  text: definePiece({
    label: "Text",
    fields: {
      text: richText({ label: "Text", max: 1200, required: true, colors: tones }),
      size: style({
        label: "Size",
        options: sizes,
      }),
      color: style({ label: "Color", options: { text: "Default", soft: "Soft" } }),
      align,
    },
  }),
  image: definePiece({
    label: "Image",
    fields: {
      imageId: media({ label: "Image", required: true }),
      alt: text({ label: "Alternative text", max: 160, required: true }),
      caption: text({ label: "Caption", max: 160 }),
      href: link({ label: "Link" }),
      shape: style({
        label: "Shape",
        options: { original: "Original", wide: "Wide", square: "Square", tall: "Tall" },
      }),
      focus,
      width,
      align,
      corners,
      opens: style({ label: "Its link opens in", options: { same: "The same tab", new: "A new tab" } }),
    },
  }),
  button: definePiece({
    label: "Button",
    fields: {
      label: text({ label: "Text", max: 40, required: true }),
      href: link({ label: "Link", required: true }),
      look: style({ label: "Type", options: { solid: "Solid", outline: "Outline", plain: "Link" } }),
      size: style({ label: "Size", options: sizes }),
      fill: style({ label: "Color of a solid one", options: { site: "The usual one", ...grounds } }),
      icon: style({ label: "Icon", options: icons }),
      align,
      stretch: style({ label: "Width", options: { no: "Its text", yes: "The whole column" } }),
      opens: style({ label: "It opens in", options: { same: "The same tab", new: "A new tab" } }),
    },
  }),
  list: definePiece({
    label: "List",
    fields: {
      items: list({
        label: "Items",
        max: 12,
        required: true,
        of: { text: text({ label: "Text", max: 160, required: true }) },
      }),
      marks: style({ label: "Marks", options: { check: "Checks", dot: "Dots", number: "Numbers" } }),
    },
  }),
  card: definePiece({
    label: "Card",
    fields: {
      title: text({ label: "Title", max: 80, required: true }),
      text: richText({ label: "Text", max: 400, colors: tones }),
      label: text({ label: "Link text", max: 40 }),
      href: link({ label: "Link" }),
      size: style({
        label: "Text size",
        options: sizes,
      }),
      align,
      background: style({ label: "Background", options: { outline: "Only a border", ...grounds } }),
      inner,
    },
  }),
  video: definePiece({
    label: "Video",
    fields: {
      url: video({ label: "Video", required: true }),
      title: text({ label: "Title", max: 100, required: true }),
      imageId: media({ label: "Cover" }),
      caption: text({ label: "Caption", max: 160 }),
      plays: style({
        label: "It plays",
        options: { pressed: "When pressed", loop: "By itself, muted and repeating" },
      }),
      shape: style({ label: "Shape", options: { wide: "Wide", square: "Square", tall: "Upright" } }),
      width,
      align,
      corners,
    },
  }),
  gallery: definePiece({
    label: "Gallery",
    fields: {
      images: list({
        label: "Images",
        max: 24,
        required: true,
        of: {
          imageId: media({ label: "Image", required: true }),
          alt: text({ label: "Alternative text", max: 160, required: true }),
          caption: text({ label: "Caption", max: 160 }),
        },
      }),
      across: style({ label: "Side by side", options: { three: "Three", two: "Two", four: "Four" } }),
      shape: style({
        label: "Shape",
        options: { square: "Square", wide: "Wide", tall: "Tall", original: "Original" },
      }),
      gap: style({ label: "Gap", options: { small: "SM", none: "None", large: "LG" } }),
      corners,
      enlarge: style({ label: "Pressing one enlarges it", options: { no: "No", yes: "Yes" } }),
    },
  }),
  faq: definePiece({
    label: "Questions and answers",
    fields: {
      items: list({
        label: "Questions",
        max: 24,
        required: true,
        of: {
          question: text({ label: "Question", max: 160, required: true }),
          answer: richText({ label: "Answer", max: 1200, required: true, colors: tones }),
        },
      }),
      starts: style({
        label: "On the site, they start",
        options: { closed: "Closed", first: "First open", open: "Open" },
      }),
      look: style({ label: "Type", options: { lines: "Lines", boxes: "Boxes" } }),
    },
  }),
  testimonial: definePiece({
    label: "Testimonial",
    fields: {
      quote: richText({ label: "Quote", max: 500, required: true, colors: tones }),
      name: text({ label: "Who says it", max: 80, required: true }),
      role: text({ label: "Role or company", max: 100 }),
      imageId: media({ label: "Photo" }),
      size: style({ label: "Size", options: { medium: "MD", large: "LG", small: "SM" } }),
      background: style({ label: "Background", options: { none: "None", outline: "Only a border", ...grounds } }),
      inner,
    },
  }),
  separator: definePiece({
    label: "Separator",
    fields: {
      look: style({ label: "Type", options: { line: "Line", empty: "Empty space" } }),
      size: style({ label: "Size", options: { medium: "MD", small: "SM", large: "LG" } }),
    },
  }),
};

export type PieceProps<Type extends keyof typeof pieces> = PropsOf<(typeof pieces)[Type]>;

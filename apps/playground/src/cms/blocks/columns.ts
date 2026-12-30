import {
  type PropsOf,
  columns,
  defineBlock,
  definePiece,
  link,
  media,
  richText,
  style,
  text,
  video,
} from "@inkrivet/sdk";
import { look } from "./look.ts";

export const pieces = {
  heading: definePiece({
    label: "Heading",
    fields: {
      text: richText({ label: "Heading", max: 100, required: true, levels: [2, 3] }),
      size: style({ label: "Size", options: { normal: "MD", small: "SM", large: "LG" } }),
    },
  }),
  text: definePiece({
    label: "Text",
    fields: {
      text: richText({ label: "Text", max: 600, required: true, colors: { accent: "Accent" } }),
      size: style({ label: "Size", options: { normal: "MD", small: "SM", large: "LG" } }),
    },
  }),
  image: definePiece({
    label: "Image",
    fields: {
      imageId: media({ label: "Image", required: true }),
      alt: text({ label: "Alternative text", max: 160, required: true }),
    },
  }),
  button: definePiece({
    label: "Button",
    fields: {
      label: text({ label: "Text", max: 40, required: true }),
      href: link({ label: "Link", required: true }),
    },
  }),
  video: definePiece({
    label: "Video",
    fields: {
      url: video({ label: "Video", required: true }),
      title: text({ label: "Title", max: 100, required: true }),
      imageId: media({ label: "Cover" }),
    },
  }),
};

export const columnsBlock = defineBlock({
  type: "columns",
  version: 1,
  label: "Columns",
  fields: { columns: columns({ label: "Columns", required: true, pieces }), ...look },
});

export type ColumnsProps = PropsOf<typeof columnsBlock>;
export type PieceProps<Type extends keyof typeof pieces> = PropsOf<(typeof pieces)[Type]>;

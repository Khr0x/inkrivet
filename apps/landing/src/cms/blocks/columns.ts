import { type PropsOf, anchor, columns, defineBlock, style } from "@inkrivet/sdk";
import { look } from "../look.ts";
import { pieces } from "../pieces.ts";

export const columnsBlock = defineBlock({
  type: "columns",
  version: 1,
  label: "Columns",
  fields: {
    columns: columns({ label: "Columns", required: true, pieces }),
    anchor: anchor({ label: "Anchor" }),
    ...look("white"),
    width: style({
      label: "Width",
      options: { wide: "Wide", medium: "Medium", narrow: "Narrow", full: "Edge to edge" },
    }),
    gap: style({ label: "Gap between columns", options: { normal: "MD", small: "SM", large: "LG" } }),
    stack: style({
      label: "Gap between items",
      options: { normal: "MD", none: "None", small: "SM", large: "LG" },
    }),
    height: style({
      label: "Height",
      options: { content: "As tall as its content", half: "Half the screen", screen: "The whole screen" },
    }),
    position: style({ label: "Vertical align", options: { top: "Top", middle: "Middle", bottom: "Bottom" } }),
  },
});

export type ColumnsProps = PropsOf<typeof columnsBlock>;

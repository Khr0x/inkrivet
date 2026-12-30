import { type PropsOf, anchor, defineBlock, integer, list, richText, select, text } from "@inkrivet/sdk";
import { look, titleSize } from "./look.ts";

export const products = defineBlock({
  type: "products",
  version: 1,
  label: "Products",
  fields: {
    anchor: anchor({ label: "Anchor" }),
    title: richText({ label: "Title", max: 100, required: true, levels: [2, 3] }),
    items: list({
      label: "Products",
      max: 50,
      required: true,
      of: {
        name: text({ label: "Name", max: 80, required: true }),
        priceMinor: integer({ label: "Price", min: 0, max: 100_000_000, decimals: 2 }),
        currency: select({ label: "Currency", options: { MXN: "Mexican pesos (MXN)" } }),
      },
    }),
    ...look,
    titleSize,
  },
});

export type ProductsProps = PropsOf<typeof products>;

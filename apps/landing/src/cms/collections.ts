import { defineCollection } from "@inkrivet/sdk";
import { columnsBlock } from "./blocks/columns.ts";
import { post } from "./blocks/post.ts";

export const blog = defineCollection({
  name: "blog",
  label: "Blog",
  item: "Post",
  path: "/blog",
  block: post,
  title: "title",
  description: "summary",
  date: "date",
  start: { block: columnsBlock, pieces: ["text"], props: { width: "narrow" } },
});

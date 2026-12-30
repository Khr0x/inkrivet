import { createHash } from "node:crypto";
import type { Collection } from "./collection.ts";
import type { Fields, Rule } from "./fields.ts";
import type { Site } from "./site.ts";

/** Document format that this version of the SDK and the backend produce and read. */
export const SCHEMA_VERSION = 1;

/**
 * Rules of the site as JSON, for the backend. The identifier comes from the content: if
 * anything changes, the web and the backend stop matching until both are deployed.
 */
export function toManifest(site: Site) {
  const rules = {
    schemaVersion: SCHEMA_VERSION,
    themes: site.themes,
    ...(site.style && { style: plain(site.style) }),
    layouts: site.layouts,
    blocks: site.blocks.map(({ type, version, label, fields }) => ({
      type,
      version,
      label,
      fields: plain(fields),
    })),
    ...(site.collections?.length && { collections: site.collections.map(plainCollection) }),
  };
  const hash = createHash("sha256").update(JSON.stringify(rules)).digest("hex");
  return { manifestId: `${site.id}-${hash.slice(0, 12)}`, ...rules };
}

/** Its blocks, by their type. */
function plainCollection({ name, label, item, path, block, title, description, date, start }: Collection) {
  const begin = start && { block: start.block.type, pieces: start.pieces, props: start.props ?? {} };
  return {
    name,
    label,
    item,
    path,
    block: block.type,
    title,
    ...(description && { description }),
    ...(date && { date }),
    ...(begin && { start: begin }),
  };
}

function plainRule(rule: Rule): object {
  if (rule.kind === "list") return { ...rule, fields: plain(rule.fields) };
  if (rule.kind !== "columns") return rule;
  return { ...rule, pieces: rule.pieces.map((piece) => ({ ...piece, fields: plain(piece.fields) })) };
}

function plain(fields: Fields): object {
  const entries = Object.entries(fields).map(([name, { label, required, rule }]) => {
    return [name, { label, required, rule: plainRule(rule) }];
  });
  return Object.fromEntries(entries);
}

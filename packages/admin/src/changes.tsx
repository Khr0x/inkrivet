import type { Document, Manifest } from "@inkrivet/client/studio";
import { type FieldChange, type PageChange, summarize } from "@inkrivet/editor";
import { splitField } from "@inkrivet/sdk/schema";
import { Badge } from "@inkrivet/ui/components/badge";
import {
  type Block,
  definitionOf,
  describeBlock,
  describeField,
  describeSiteField,
  describePageField,
  pageName,
  showSiteValue,
} from "./describe.ts";
import { Value } from "./images.tsx";

const kinds = { added: "New", removed: "Removed", changed: "Changed" };
interface ChangesProps {
  /** `null` if there is nothing yet. */
  before: Document | null;
  after: Document;
  manifest: Manifest;
  /** Also what visitors cannot see. */
  hidden?: boolean;
}

/** What changes from one document to another, with the names editors see. */
export function Changes({ before: old, after: document, manifest, hidden }: ChangesProps) {
  const { pages, site } = summarize(old, document, { hidden });
  return (
    <>
      {site.length > 0 && (
        <section className="grid gap-3">
          <h3 className="font-medium">Whole site</h3>
          <Fields
            changes={site.map(({ field, before, after }) => ({
              field,
              before: showSiteValue(field, before, old!, manifest),
              after: showSiteValue(field, after, document, manifest),
            }))}
            label={(field) => describeSiteField(manifest, field)}
          />
        </section>
      )}
      {pages.map((change) => (
        <PageChanges key={change.page.id} change={change} document={document} manifest={manifest} />
      ))}
    </>
  );
}

function PageChanges({
  change,
  document,
  manifest,
}: Omit<ChangesProps, "before" | "after" | "hidden"> & { document: Document; change: PageChange }) {
  const { kind, page, fields, blocks, reordered } = change;
  const describe = (block: Block) => describeBlock(manifest, block);
  /** In form order: the server does not keep the order of the properties. */
  const sorted = (block: Block, fields: FieldChange[]) => {
    const order = Object.keys(definitionOf(manifest, block)?.fields ?? {});
    // Each translation after its original.
    const place = ({ field }: FieldChange) => order.indexOf(splitField(field).path);
    return fields.toSorted((a, b) => place(a) - place(b));
  };
  return (
    <section className="grid gap-3">
      <h3 className="flex items-center gap-2 font-medium">
        {pageName(document, page, manifest)}
        {kind !== "changed" && <Badge variant="secondary">{kinds[kind]}</Badge>}
      </h3>
      <Fields changes={fields} label={(field) => ({ label: describePageField(field) })} />
      {reordered && <p>The order of the sections changes.</p>}
      {blocks.map(({ kind, block, fields, visible }) => (
        <div key={block.id} className="grid gap-3 rounded-lg border p-3">
          <p className="flex items-center justify-between gap-2 font-medium">
            {describe(block).label}
            <Badge variant="secondary">
              {visible === undefined ? kinds[kind] : visible ? "Now visible" : "Now hidden"}
              {kind === "added" && !block.visible && ", hidden"}
            </Badge>
          </p>
          {kind !== "changed" && <p className="text-muted-foreground">{describe(block).summary}</p>}
          <Fields changes={sorted(block, fields)} label={(field) => describeField(manifest, block, field)} />
        </div>
      ))}
    </section>
  );
}

interface FieldsProps {
  changes: FieldChange[];
  label: (field: string) => Pick<ReturnType<typeof describeField>, "label"> & Partial<ReturnType<typeof describeField>>;
}

const Fields = ({ changes, label }: FieldsProps) =>
  changes.length > 0 && (
    <dl className="grid gap-3">
      {changes.map(({ field, before, after }) => {
        const { label: name, definition } = label(field);
        return (
          <div key={field} className="grid gap-0.5 wrap-anywhere">
            <dt className="text-muted-foreground">{name}</dt>
            <dd>
              <span className="sr-only">Before: </span>
              <del className="text-muted-foreground">
                <Value value={before} definition={definition} />
              </del>
            </dd>
            <dd>
              <span className="sr-only">Now: </span>
              <Value value={after} definition={definition} />
            </dd>
          </div>
        );
      })}
    </dl>
  );

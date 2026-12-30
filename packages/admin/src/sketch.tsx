import { cn } from "cn";
import { type FieldDefinition, tabOf } from "./describe.ts";

type Part = "title" | "text" | "button" | "cards" | "columns" | "form" | "image";

/** What a field looks like on the page, more or less. What is optional is left out, except for its texts. */
function partOf({ rule, required }: FieldDefinition, hasTitle: boolean): Part | undefined {
  switch (rule.kind) {
    case "text":
      return hasTitle ? "text" : "title";
    case "link":
      return "button";
    case "list":
    case "entries":
      return "cards";
    case "columns":
      return "columns";
    case "questions":
      return "form";
    case "media":
    case "video":
      return required ? "image" : undefined;
  }
}

/** The parts of a section, once each and in their order. */
function partsOf(fields: Record<string, FieldDefinition>): Part[] {
  const parts: Part[] = [];
  for (const field of Object.values(fields)) {
    if (tabOf(field) !== "content") continue;
    const part = partOf(field, parts.includes("title"));
    if (part && !parts.includes(part)) parts.push(part);
  }
  return parts;
}

const LINE = "rounded-full bg-foreground/20";
const BOX = "rounded-xs bg-foreground/15";

const DRAWN: Record<Exclude<Part, "image">, React.ReactNode> = {
  title: <div className="h-1.5 w-3/5 shrink-0 rounded-full bg-foreground/60" />,
  text: <div className={cn("h-1 w-4/5 shrink-0", LINE)} />,
  button: <div className="h-2 w-5 shrink-0 rounded-xs bg-primary" />,
  cards: (
    <div className="grid min-h-0 flex-1 grid-cols-3 gap-1">
      <div className={BOX} />
      <div className={BOX} />
      <div className={BOX} />
    </div>
  ),
  columns: (
    <div className="grid min-h-0 flex-1 grid-cols-2 gap-1">
      <div className="rounded-xs border border-dashed border-foreground/40" />
      <div className="rounded-xs border border-dashed border-foreground/40" />
    </div>
  ),
  form: (
    <div className="grid min-h-0 flex-1 gap-1">
      <div className="rounded-xs border border-foreground/30" />
      <div className="rounded-xs border border-foreground/30" />
    </div>
  ),
};

/** What a section is made of, drawn: only the site knows how it really looks. */
export function Sketch({ fields }: { fields: Record<string, FieldDefinition> }) {
  const parts = partsOf(fields);
  return (
    <div aria-hidden className="flex h-14 w-22 shrink-0 gap-1.5 rounded-md border bg-card p-2">
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1">
        {parts.map(
          (part) =>
            part !== "image" && (
              <div key={part} className="contents">
                {DRAWN[part]}
              </div>
            ),
        )}
      </div>
      {parts.includes("image") && <div className={cn("w-2/5", BOX)} />}
    </div>
  );
}

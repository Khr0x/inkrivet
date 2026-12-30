import type { Editor } from "@inkrivet/editor";
import { FieldDescription, FieldGroup } from "@inkrivet/ui/components/field";
import type { Area } from "@inkrivet/sdk/schema";
import { Palette, PanelBottom, PanelTop, X } from "lucide-react";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import { AREA_NAMES, type FieldDefinition } from "./describe.ts";
import { FieldControl, type FormContext } from "./fields.tsx";
import { IconButton } from "./icon-button.tsx";

/** What the panel calls how the whole site looks. */
export const STYLE_TITLE = "Site style";

interface StyleFormProps {
  editor: Editor;
  /** Only of the header or the footer. */
  area?: Area;
  options: Record<string, FieldDefinition>;
  onChoose: (name: string, value: string) => void;
  onClose: () => void;
  /** Before the options. */
  children?: ReactNode;
}

export const AREA_ICONS = { header: PanelTop, footer: PanelBottom };

/** How the whole site looks. What is chosen shows on the page right away. */
export function StyleForm({ editor, area, options, onChoose, onClose, children }: StyleFormProps) {
  const issues = useStore(editor.store, (state) => state.issues);
  const style = useStore(editor.store, (state) => state.document.style);
  const issue = (path: string) => issues.find(({ blockId, field }) => !blockId && field === path)?.code;

  const Icon = area ? AREA_ICONS[area] : Palette;
  const context: FormContext = {
    links: [],
    issue,
    wrong: (path) => !!issue(path),
    edit: (path, value) => onChoose(path.slice("style.".length), String(value)),
    expire: editor.expire,
  };
  return (
    <form onSubmit={(event) => event.preventDefault()} className="grid gap-5 p-4 pb-16">
      <div className="grid gap-1">
        <div className="flex items-center justify-between gap-2">
          <h1
            tabIndex={-1}
            className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight outline-none"
          >
            <Icon aria-hidden className="size-4.5 shrink-0" />
            <span className="truncate">{area ? AREA_NAMES[area] : STYLE_TITLE}</span>
          </h1>
          <IconButton type="button" label="Close" className="-my-1" onClick={onClose}>
            <X />
          </IconButton>
        </div>
        <FieldDescription>It changes every page. Your visitors see it when you publish.</FieldDescription>
      </div>
      {children}
      <FieldGroup className="gap-5">
        {Object.entries(options).map(([name, field]) => (
          <FieldControl key={name} path={`style.${name}`} field={field} value={style?.[name]} context={context} />
        ))}
      </FieldGroup>
    </form>
  );
}

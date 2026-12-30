import { FieldGroup } from "@inkrivet/ui/components/field";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@inkrivet/ui/components/tabs";
import { type FieldDefinition, type Tab, tabOf } from "./describe.ts";
import { FieldControl, type FormContext } from "./fields.tsx";
import { Wrong } from "./labeled-field.tsx";

interface FieldTabsProps {
  fields: Record<string, FieldDefinition>;
  values: Record<string, unknown>;
  /** What goes before the name of each field in its path. */
  prefix?: string;
  context: FormContext;
  /** It stays when going from one section to another. */
  tab: Tab;
  onTab: (tab: Tab) => void;
}

const TABS: { tab: Tab; label: string }[] = [
  { tab: "content", label: "Content" },
  { tab: "style", label: "Style" },
];

/** The fields of a section or a piece, with how it looks apart. */
export function FieldTabs({ fields, values, prefix = "", context, tab, onTab }: FieldTabsProps) {
  // The anchor is for whoever links to the section: what it says goes first.
  const last = ([, { rule }]: [string, FieldDefinition]) => Number(rule.kind === "anchor");
  const inTab = (tab: Tab) =>
    Object.entries(fields)
      .filter(([, field]) => tabOf(field) === tab)
      .sort((a, b) => last(a) - last(b));
  const group = (tab: Tab) => (
    <FieldGroup className="gap-5">
      {inTab(tab).map(([name, field]) => (
        <FieldControl key={name} path={prefix + name} field={field} value={values[name]} context={context} />
      ))}
    </FieldGroup>
  );
  const shown = TABS.filter(({ tab }) => inTab(tab).length > 0);
  // With only one kind of field there is nothing to choose.
  if (shown.length < 2) return shown[0] ? group(shown[0].tab) : null;
  return (
    <Tabs value={tab} onValueChange={(next) => onTab(next as Tab)} className="gap-5">
      <TabsList variant="line" aria-label="What to edit" className="w-full justify-start gap-2 border-b p-0">
        {shown.map(({ tab, label }) => (
          <TabsTrigger key={tab} value={tab} className="flex-none px-3 after:-bottom-px!">
            {label}
            {/* What the server rejected there, which may not be in sight. */}
            {inTab(tab).some(([name]) => context.wrong(prefix + name)) && <Wrong />}
          </TabsTrigger>
        ))}
      </TabsList>
      {shown.map(({ tab }) => (
        <TabsContent key={tab} value={tab}>
          {group(tab)}
        </TabsContent>
      ))}
    </Tabs>
  );
}

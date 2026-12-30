import type { Document, Manifest } from "@inkrivet/client/studio";
import {
  type Collection,
  type Command,
  type Language,
  type PageSettings,
  aliasesOf,
  collectionOf,
  entryDescription,
  entryTitle,
  freePath,
  newEntry,
  newPage,
  pathProblem,
  settingsCommands,
  settingsOf,
  toPath,
} from "@inkrivet/editor";
import { Button } from "@inkrivet/ui/components/button";
import { Checkbox } from "@inkrivet/ui/components/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@inkrivet/ui/components/dialog";
import { Field, FieldGroup, FieldLabel } from "@inkrivet/ui/components/field";
import { Input } from "@inkrivet/ui/components/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@inkrivet/ui/components/select";
import { Textarea } from "@inkrivet/ui/components/textarea";
import { type ReactNode, useId, useRef, useState } from "react";
import { type Page, explainIssue, pageName } from "./describe.ts";
import { CONTROLS } from "./items.tsx";
import { LanguagesForm } from "./languages-form.tsx";
import { LabeledField } from "./labeled-field.tsx";
import { SiteForm } from "./site-form.tsx";
import { PageWords, SiteWords } from "./words-dialog.tsx";
import { useChecked } from "./use-checked.ts";

/** What is being done: a new page, maybe a copy of another, or the settings of one or of the site. */
export type PageTask =
  | { op: "new"; source?: Page }
  | { op: "entry"; collection: Collection; source?: Page }
  | { op: "settings"; page: Page; field?: string }
  | { op: "site"; field?: string }
  | { op: "languages" };

interface PageDialogProps {
  document: Document;
  manifest: Manifest;
  /** `undefined` if it is not known yet what is published; `null` if nothing is. */
  published?: Document | null;
  /** Being translated: only the words are edited. */
  language?: Language;
  task?: PageTask;
  onClose: () => void;
  /** Already closed: time to set the focus. */
  onClosed: () => void;
  /** Without a page, the changes belong to the whole site. */
  onSubmit: (commands: Command[], page?: Page) => void;
}

export function PageDialog({ task, language, onClose, onClosed, ...props }: PageDialogProps) {
  const form = useRef<HTMLFormElement>(null);
  // While closing it is still drawn for a moment.
  const last = useRef(task);
  if (task) last.current = task;
  const shown = last.current;
  return (
    <Dialog open={!!task} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="max-h-[90dvh] scroll-pb-24 overflow-y-auto sm:max-w-md"
        onOpenAutoFocus={(event) => {
          const field = (name: string) => form.current?.querySelector(`[data-field="${CSS.escape(name)}"]`);
          const asked = task && "field" in task && task.field;
          // Without a menu link, the name is the title.
          const place = (asked && field(asked)) || field("label") || field("title") || field("main") || form.current;
          const control = place?.querySelector<HTMLElement>(CONTROLS);
          if (!control) return;
          event.preventDefault();
          control.focus();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        {shown?.op === "new" && <NewPage ref={form} {...props} source={shown.source} />}
        {shown?.op === "entry" && (
          <NewEntry ref={form} {...props} collection={shown.collection} source={shown.source} />
        )}
        {shown?.op === "settings" && !language && <Settings ref={form} {...props} page={shown.page} />}
        {shown?.op === "settings" && language && (
          <PageWords ref={form} {...props} language={language} page={shown.page} />
        )}
        {shown?.op === "site" && !language && (
          <SiteForm ref={form} document={props.document} manifest={props.manifest} onSubmit={props.onSubmit} />
        )}
        {shown?.op === "site" && language && <SiteWords ref={form} {...props} language={language} />}
        {shown?.op === "languages" && <LanguagesForm ref={form} {...props} />}
      </DialogContent>
    </Dialog>
  );
}

type FormProps = Pick<PageDialogProps, "document" | "manifest" | "published" | "onSubmit"> & {
  ref: React.Ref<HTMLFormElement>;
};

const BLANK = "blank";

function NewPage({ ref, document, manifest, source, onSubmit }: FormProps & { source?: Page }) {
  const [name, setName] = useState("");
  /** Until it is touched, it comes from the name. */
  const [typed, setTyped] = useState<string>();
  const [from, setFrom] = useState(source?.id ?? BLANK);
  const [linked, setLinked] = useState(true);
  /** An entry is copied from its own list. */
  const plain = document.pages.filter(({ collection }) => !collection);
  const path = typed ?? freePath(document, name);
  const { failed, onSubmit: submit } = useChecked(
    { name: !name.trim(), path: !!pathProblem(document, toPath(path)) || !path },
    () => {
      const title = name.trim();
      const page = newPage(
        manifest,
        { path: toPath(path), title },
        document.pages.find(({ id }) => id === from),
      );
      const commands: Command[] = [{ op: "page.insert", pageId: page.id, page }];
      if (linked) commands.push({ op: "page.menu", pageId: page.id, label: title });
      onSubmit(commands, page);
    },
  );
  return (
    <form ref={ref} onSubmit={submit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Add page</DialogTitle>
        <DialogDescription>It is added to the draft. Your visitors will see it when you publish.</DialogDescription>
      </DialogHeader>
      <FieldGroup className="gap-5">
        <LabeledField label="Name" path="name" error={failed.name ? "Write a name." : undefined}>
          {(control) => <Input {...control} value={name} onChange={(event) => setName(event.currentTarget.value)} />}
        </LabeledField>
        <PathField document={document} value={path} onChange={setTyped} failed={failed.path} />
        <LabeledField label="Start with" path="from">
          {(control) => (
            <Select value={from} onValueChange={setFrom}>
              <SelectTrigger {...control} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={BLANK}>A blank page</SelectItem>
                {plain.map((page) => (
                  <SelectItem key={page.id} value={page.id}>
                    A copy of “{pageName(document, page, manifest)}”
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </LabeledField>
        <Check checked={linked} onChange={setLinked}>
          Put a link in the menu
        </Check>
      </FieldGroup>
      <DialogFooter>
        <Button type="submit">Add page</Button>
      </DialogFooter>
    </form>
  );
}

/** Only its name: the rest is written on its page. */
function NewEntry({
  ref,
  document,
  manifest,
  collection,
  source,
  onSubmit,
}: FormProps & { collection: Collection; source?: Page }) {
  const [name, setName] = useState("");
  const [typed, setTyped] = useState<string>();
  const path = typed ?? freePath(document, name, collection.path);
  const item = collection.item.toLowerCase();
  const { failed, onSubmit: submit } = useChecked(
    { name: !name.trim(), path: !!pathProblem(document, toPath(path)) || !path },
    () => {
      const page = newEntry(manifest, collection, { path: toPath(path), title: name.trim() }, source);
      onSubmit([{ op: "page.insert", pageId: page.id, page }], page);
    },
  );
  return (
    <form ref={ref} onSubmit={submit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{source ? `Duplicate ${item}` : `Add ${item}`}</DialogTitle>
        <DialogDescription>
          {source && `With everything “${pageName(document, source, manifest)}” has. `}
          It starts as a draft: your visitors cannot see it until you show it on the site.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup className="gap-5">
        <LabeledField label="Name" path="name" error={failed.name ? "Write a name." : undefined}>
          {(control) => <Input {...control} value={name} onChange={(event) => setName(event.currentTarget.value)} />}
        </LabeledField>
        <PathField document={document} value={path} onChange={setTyped} failed={failed.path} />
      </FieldGroup>
      <DialogFooter>
        <Button type="submit">Add {item}</Button>
      </DialogFooter>
    </form>
  );
}

function Settings({ ref, document, manifest, published, page, onSubmit }: FormProps & { page: Page }) {
  const [{ label = "", ...initial }] = useState(() => settingsOf(document, page));
  const [values, setValues] = useState(initial);
  const [linked, setLinked] = useState("label" in settingsOf(document, page));
  const [name, setName] = useState(label);
  const [redirect, setRedirect] = useState(true);
  const set = (change: Partial<PageSettings>) => setValues((before) => ({ ...before, ...change }));

  const isHome = page.path === "/";
  /** What search engines show of an entry if nothing else is written. */
  const own = collectionOf(manifest, page) && {
    title: entryTitle(manifest, page),
    description: entryDescription(manifest, page),
  };
  // The one visitors know. Without knowing what is published, the current one is assumed.
  const known =
    published === undefined ? page.path : published?.pages.find(({ id, hidden }) => id === page.id && !hidden)?.path;
  const path = toPath(values.path);
  const moved = path !== page.path && known !== undefined && path !== known;

  const { failed, onSubmit: submit } = useChecked(
    {
      name: linked && !name.trim(),
      path: !values.path.trim() || !!pathProblem(document, path, page.id),
      title: !own && !values.title.trim(),
    },
    () => {
      const others = aliasesOf(document, page.id).filter((from) => from !== known);
      const aliases = moved && redirect ? [...others, known] : others;
      const next: PageSettings = {
        path,
        title: values.title.trim(),
        description: values.description.trim(),
        index: values.index,
        ...(linked && { label: name.trim() }),
      };
      onSubmit(settingsCommands(document, manifest, page, next, aliases), page);
    },
  );
  return (
    <form ref={ref} onSubmit={submit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>{own ? "Address and search engines" : "Name and address"}</DialogTitle>
        <DialogDescription>
          Of the page “{pageName(document, page, manifest)}”. The site changes when you publish.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup className="gap-5">
        <Check checked={linked} onChange={setLinked}>
          It has a link in the menu
        </Check>
        {linked && (
          <LabeledField
            label="Name in the menu"
            path="label"
            error={failed.name ? "Write what the menu calls it." : undefined}
          >
            {(control) => (
              <Input
                {...control}
                value={name}
                onChange={({ currentTarget: { value } }) => {
                  // If they had the same name, they change together.
                  if (!own && values.title === name) set({ title: value });
                  setName(value);
                }}
              />
            )}
          </LabeledField>
        )}
        {isHome ? (
          <LabeledField label="Address" path="path" hint="It is the home page: its address does not change.">
            {(control) => <Input {...control} value="/" readOnly />}
          </LabeledField>
        ) : (
          <PathField
            document={document}
            pageId={page.id}
            value={values.path}
            onChange={(path) => set({ path })}
            failed={failed.path}
          />
        )}
        {moved && (
          <Check checked={redirect} onChange={setRedirect}>
            Whoever uses {known} will reach the new address
          </Check>
        )}
        <LabeledField
          label={own ? "Title for search engines" : "Title"}
          path="title"
          hint={own ? "Leave it empty to show its name." : "Shown in the browser tab and in search engines."}
          error={failed.title ? "Write a title." : undefined}
        >
          {(control) => (
            <Input
              {...control}
              value={values.title}
              placeholder={own?.title}
              onChange={(event) => set({ title: event.currentTarget.value })}
            />
          )}
        </LabeledField>
        <LabeledField label="Description for search engines" path="description">
          {(control) => (
            <Textarea
              {...control}
              value={values.description}
              placeholder={own?.description}
              onChange={(event) => set({ description: event.currentTarget.value })}
            />
          )}
        </LabeledField>
        <Check checked={values.index} onChange={(index) => set({ index })}>
          Shown in search engines
        </Check>
      </FieldGroup>
      <DialogFooter>
        <Button type="submit">Save</Button>
      </DialogFooter>
    </form>
  );
}

interface PathFieldProps {
  document: Document;
  pageId?: string;
  value: string;
  onChange: (path: string) => void;
  /** They tried to save it like this. */
  failed: boolean;
}

function PathField({ document, pageId, value, onChange, failed }: PathFieldProps) {
  const code = value.trim() ? pathProblem(document, toPath(value), pageId) : failed ? "required" : undefined;
  return (
    <LabeledField
      label="Address"
      path="path"
      hint={`${location.host}${toPath(value)}`}
      error={code && (code === "required" ? "Write an address, such as /tastings." : explainIssue(code))}
    >
      {(control) => (
        <Input
          {...control}
          value={value}
          autoCapitalize="none"
          spellCheck={false}
          onChange={(event) => onChange(event.currentTarget.value)}
          // People type it as it comes; the address allows no accents, spaces or capital letters.
          onBlur={() => value.trim() && toPath(value) !== value && onChange(toPath(value))}
        />
      )}
    </LabeledField>
  );
}

function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <Field orientation="horizontal">
      <Checkbox id={id} checked={checked} onCheckedChange={(next) => onChange(next === true)} />
      <FieldLabel htmlFor={id} className="font-normal wrap-anywhere">
        {children}
      </FieldLabel>
    </Field>
  );
}

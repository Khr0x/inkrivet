import type { Document, Manifest } from "@inkrivet/client/studio";
import { type Command, type Language, type MenuLink, linkId, mainLanguage } from "@inkrivet/editor";
import { Button } from "@inkrivet/ui/components/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@inkrivet/ui/components/dialog";
import { FieldGroup } from "@inkrivet/ui/components/field";
import { Input } from "@inkrivet/ui/components/input";
import { Textarea } from "@inkrivet/ui/components/textarea";
import { type Ref, useState } from "react";
import { type Page, pageName } from "./describe.ts";
import { LabeledField } from "./labeled-field.tsx";

interface Word {
  /** To take the focus to it. */
  path: string;
  label: string;
  original: string;
  /** What it says now in that language. */
  word?: string;
  long?: boolean;
  command: (value: string | undefined) => Command;
}

interface WordsProps {
  ref: Ref<HTMLFormElement>;
  document: Document;
  manifest: Manifest;
  language: Language;
  onSubmit: (commands: Command[]) => void;
}

/** What search engines and the menu show of a page, in another language. */
export function PageWords({ page, ...props }: WordsProps & { page: Page }) {
  const { document, manifest, language } = props;
  const code = language.code;
  const link = document.globals.navigation.find(({ pageId }) => pageId === page.id);
  const words = page.translations?.[code];
  const translate = (field: "label" | "title" | "description") => (value: string | undefined) =>
    ({ op: "page.translate", pageId: page.id, language: code, field, value }) satisfies Command;
  return (
    <WordsForm
      {...props}
      title="Name and title"
      description={`Of the page “${pageName(document, page, manifest)}”.`}
      words={[
        {
          path: "label",
          label: "Name in the menu",
          original: link?.label ?? "",
          word: link?.translations?.[code],
          command: translate("label"),
        },
        {
          path: "title",
          label: "Title",
          original: page.seo.title,
          word: words?.title,
          command: translate("title"),
        },
        {
          path: "description",
          label: "Description for search engines",
          original: page.seo.description,
          word: words?.description,
          long: true,
          command: translate("description"),
        },
      ]}
    />
  );
}

/** With that name in another language, or without any. */
function named({ translations, ...link }: MenuLink, language: string, value: string | undefined): MenuLink {
  const { [language]: _, ...others } = translations ?? {};
  const words = value ? { ...others, [language]: value } : others;
  return Object.keys(words).length ? { ...link, translations: words } : link;
}

/** The menu and the footer in another language. The name of the site is the same in all of them. */
export function SiteWords(props: WordsProps) {
  const { globals } = props.document;
  const language = props.language.code;
  return (
    <WordsForm
      {...props}
      title="Menu and footer"
      description="Shown on every page."
      words={[
        ...globals.navigation.map(
          (link, index): Word => ({
            path: `navigation.${index}`,
            label: `Link ${index + 1}`,
            original: link.label,
            word: link.translations?.[language],
            command: (value) =>
              link.pageId
                ? { op: "page.translate", pageId: link.pageId, language, field: "label", value }
                : { op: "site.link", id: linkId(link), value: named(link, language, value) },
          }),
        ),
        {
          path: "footer",
          label: "Footer",
          original: globals.footer,
          word: globals.translations?.[language]?.footer,
          long: true,
          command: (value) => ({ op: "site.translate", language, field: "footer", value }),
        },
      ]}
    />
  );
}

interface WordsFormProps extends WordsProps {
  title: string;
  description: string;
  words: Word[];
}

function WordsForm({ ref, document, language, onSubmit, title, description, words }: Omit<WordsFormProps, "manifest">) {
  const main = mainLanguage(document);
  const shown = words.filter(({ original }) => original.trim());
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(shown.map(({ path, word = "" }) => [path, word])),
  );
  return (
    <form
      ref={ref}
      noValidate
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        const changed = shown.filter(({ path, word = "" }) => values[path]!.trim() !== word);
        onSubmit(changed.map(({ path, command }) => command(values[path]!.trim() || undefined)));
      }}
    >
      <DialogHeader>
        <DialogTitle>
          {title} in <span lang={language.code}>{language.label}</span>
        </DialogTitle>
        <DialogDescription>
          {description} What you leave empty shows in {main.label}. The rest is changed there.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup className="gap-5">
        {shown.map(({ path, label, original, long }) => (
          <LabeledField
            key={path}
            label={label}
            path={path}
            hint={
              <>
                {main.label}:{" "}
                <span lang={main.code} className="whitespace-pre-line text-foreground">
                  {original}
                </span>
              </>
            }
          >
            {(control) => {
              const Control = long ? Textarea : Input;
              return (
                <Control
                  {...control}
                  lang={language.code}
                  value={values[path]}
                  onChange={({ currentTarget: { value } }: { currentTarget: { value: string } }) =>
                    setValues((before) => ({ ...before, [path]: value }))
                  }
                />
              );
            }}
          </LabeledField>
        ))}
      </FieldGroup>
      <DialogFooter>
        <Button type="submit">Save</Button>
      </DialogFooter>
    </form>
  );
}

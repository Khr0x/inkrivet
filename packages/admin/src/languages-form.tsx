import type { Document, Manifest } from "@inkrivet/client/studio";
import { type Command, type Language, countAllMissing, languageCommands, languagesOf } from "@inkrivet/editor";
import { Button } from "@inkrivet/ui/components/button";
import { Checkbox } from "@inkrivet/ui/components/checkbox";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@inkrivet/ui/components/dialog";
import { Field, FieldDescription, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@inkrivet/ui/components/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@inkrivet/ui/components/select";
import { Trash2 } from "lucide-react";
import { type Ref, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { languageName } from "./describe.ts";
import { IconButton } from "./icon-button.tsx";
import { LabeledField } from "./labeled-field.tsx";
import { textsLeft } from "./languages.tsx";

/** Those that can be chosen. Not the ones read from right to left: sites are not drawn for them. */
const CODES =
  "bg bn ca cs da de el en es et eu fi fr gl hi hr hu id is it ja ko lt lv ms nb nl pl pt pt-br ro ru sk sl sr sv sw ta th tr uk vi zh-hans zh-hant";

/** As those who edit the site look for them: the panel is in English. */
const KNOWN = CODES.split(" ")
  .map((code) => ({ code, label: languageName(code), english: languageName(code, "en") }))
  .sort((a, b) => a.english.localeCompare(b.english));

/** The same limit as in Rust. */
const MAX = 20;

interface LanguagesFormProps {
  ref: Ref<HTMLFormElement>;
  document: Document;
  manifest: Manifest;
  onSubmit: (commands: Command[]) => void;
}

/** The languages of the site: the one its texts are written in, and those they can be translated into. */
export function LanguagesForm({ ref, document, manifest, onSubmit }: LanguagesFormProps) {
  const [languages, setLanguages] = useState(() => languagesOf(document));
  const [announcement, announce] = useState("");
  const list = useRef<HTMLFieldSetElement>(null);
  const [main, ...others] = languages as [Language, ...Language[]];
  const before = languagesOf(document).slice(1);
  const removed = before.filter(({ code }) => !languages.some((language) => language.code === code));
  const free = KNOWN.filter(({ code }) => !languages.some((language) => language.code === code));
  const own = KNOWN.find(({ code }) => code === main.code) ?? { ...main, english: main.label };

  /** Already drawn, so that the focus does not get lost with what is removed. */
  function change(next: Language[], message: string) {
    flushSync(() => {
      setLanguages([main, ...next]);
      announce(message);
    });
  }
  function add(code: string) {
    const { label } = KNOWN.find((language) => language.code === code)!;
    change([...others, { code, label }], `${label}, added`);
  }
  function remove(index: number) {
    change(others.toSpliced(index, 1), `${others[index]!.label}, removed`);
    list.current?.focus();
  }

  return (
    <form
      ref={ref}
      noValidate
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(languageCommands(document, languages));
      }}
    >
      <DialogHeader>
        <DialogTitle>Languages</DialogTitle>
        <DialogDescription>
          The design is the same in all of them, and each one has its own texts. The site changes when you publish.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup className="gap-6">
        <LabeledField
          label="Your texts are written in"
          path="main"
          hint="It is what shows wherever a translation is missing. Changing it does not translate them."
        >
          {(control) => (
            <Select
              value={main.code}
              onValueChange={(code) => {
                const { label } = KNOWN.find((language) => language.code === code) ?? main;
                setLanguages([{ code, label }, ...others]);
              }}
            >
              <SelectTrigger {...control} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {[own, ...free].map((language) => (
                  <Option key={language.code} {...language} />
                ))}
              </SelectContent>
            </Select>
          )}
        </LabeledField>

        <FieldSet ref={list} tabIndex={-1} className="min-w-0 gap-3 outline-none">
          <FieldLegend variant="label" className="mb-3">
            It can be translated into
          </FieldLegend>
          {!others.length && <FieldDescription>No other language yet.</FieldDescription>}
          {others.length > 0 && (
            <ul aria-label="Other languages" className="grid gap-2">
              {others.map((language, index) => (
                <Other
                  key={language.code}
                  language={language}
                  missing={
                    before.some(({ code }) => code === language.code)
                      ? countAllMissing(document, manifest, language.code)
                      : undefined
                  }
                  onVisible={(visible) => {
                    const { visible: _, ...rest } = language;
                    setLanguages([main, ...others.with(index, visible ? { ...rest, visible } : rest)]);
                  }}
                  onRemove={() => remove(index)}
                />
              ))}
            </ul>
          )}
          {languages.length < MAX && (
            // Without a value of its own: what is chosen goes to the list.
            <Select key={others.length} value="" onValueChange={add}>
              <SelectTrigger aria-label="Add a language" className="w-full">
                <SelectValue placeholder="Add a language" />
              </SelectTrigger>
              <SelectContent>
                {free.map((language) => (
                  <Option key={language.code} {...language} />
                ))}
              </SelectContent>
            </Select>
          )}
          {removed.length > 0 && (
            <FieldDescription>
              What was written in {removed.map(({ label }) => label).join(", ")} is kept, in case you add it again.
            </FieldDescription>
          )}
          <span role="status" className="sr-only">
            {announcement}
          </span>
        </FieldSet>
      </FieldGroup>
      <DialogFooter className="sticky -bottom-6 -mx-6 -mb-6 border-t bg-background px-6 py-4">
        <Button type="submit">Save</Button>
      </DialogFooter>
    </form>
  );
}

const Option = ({ code, label, english }: { code: string; label: string; english: string }) => (
  <SelectItem value={code} textValue={english}>
    {english} {label !== english && <span lang={code}>({label})</span>}
  </SelectItem>
);

interface OtherProps {
  language: Language;
  /** `undefined` if it was just added. */
  missing?: number;
  onVisible: (visible: boolean) => void;
  onRemove: () => void;
}

function Other({ language: { code, label, visible = false }, missing, onVisible, onRemove }: OtherProps) {
  const id = useId();
  return (
    <li className="flex items-center gap-2 rounded-lg border py-2 pr-1 pl-3">
      <div className="grid min-w-0 flex-1 gap-1.5">
        <p className="flex flex-wrap items-baseline gap-x-2 font-medium">
          <span lang={code}>{label}</span>
          {missing !== undefined && (
            <span className="text-sm font-normal text-muted-foreground">
              {missing ? textsLeft(missing) : "Complete"}
            </span>
          )}
        </p>
        <Field orientation="horizontal" className="gap-2">
          <Checkbox id={id} checked={visible} onCheckedChange={(next) => onVisible(next === true)} />
          <FieldLabel htmlFor={id} className="font-normal">
            Your visitors can see it<span className="sr-only"> in {label}</span>
          </FieldLabel>
        </Field>
      </div>
      <IconButton type="button" label="Remove" aria-label={`Remove ${label}`} onClick={onRemove}>
        <Trash2 />
      </IconButton>
    </li>
  );
}

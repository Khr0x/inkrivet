import type { Document, Manifest } from "@inkrivet/client/studio";
import type { Change, Editor, Language, MenuLink } from "@inkrivet/editor";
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
import { Field, FieldError, FieldLabel } from "@inkrivet/ui/components/field";
import { type ReactNode, useState } from "react";
import { useStore } from "zustand";
import {
  describeBlock,
  describeField,
  describePageField,
  describeSiteField,
  languageName,
  pageLabels,
  pageName,
  showValue,
} from "./describe.ts";
import { Value } from "./images.tsx";

/** Someone else saved before. What to keep of your own is chosen change by change. */
export function Conflict({ editor, manifest }: { editor: Editor; manifest: Manifest }) {
  const changes = useStore(editor.store, (state) => state.changes);
  const document = useStore(editor.store, (state) => state.document);
  const [dropped, setDropped] = useState<ReadonlySet<Change>>(new Set());
  const toggle = (change: Change) =>
    setDropped((before) => {
      const next = new Set(before);
      if (!next.delete(change)) next.add(change);
      return next;
    });

  return (
    // Without `onOpenChange`: the only way out is choosing.
    <Dialog open>
      <DialogContent showCloseButton={false} className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Someone saved another version</DialogTitle>
          <DialogDescription>
            Your changes are not lost. Check the ones you want to put on top of the new version.
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-3">
          {changes.map((change, index) => {
            const id = `change-${index}`;
            const gone = change.kind === "gone";
            const { label, mine, theirs, note } = describeChange(manifest, document, change);
            // With several pages, the name of the section is not enough.
            const where =
              document.pages.length > 1 &&
              change.page &&
              !change.command.op.startsWith("page.") &&
              pageName(document, change.page, manifest);
            return (
              <li key={id} className="grid gap-2 rounded-lg border p-4 text-sm">
                <Field orientation="horizontal">
                  <Checkbox
                    id={id}
                    checked={!gone && !dropped.has(change)}
                    disabled={gone}
                    onCheckedChange={() => toggle(change)}
                  />
                  <FieldLabel htmlFor={id}>{label}</FieldLabel>
                </Field>
                {where && <p className="pl-7 text-muted-foreground">On the page “{where}”</p>}
                {mine !== undefined && (
                  <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 pl-7 [&_dd]:wrap-anywhere [&_dt]:text-muted-foreground">
                    <dt>Your version</dt>
                    <dd className="select-text">{mine}</dd>
                    {theirs !== undefined && (
                      <>
                        <dt>The other one</dt>
                        <dd>{theirs}</dd>
                      </>
                    )}
                  </dl>
                )}
                {note && <p className="pl-7 text-muted-foreground">{note}</p>}
                {gone && (
                  <FieldError className="pl-7">It was removed from the site. Copy your text if you need it.</FieldError>
                )}
              </li>
            );
          })}
        </ul>
        <DialogFooter>
          <Button onClick={() => editor.resolve(changes.filter((change) => !dropped.has(change)))}>Continue</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

interface Described {
  label: string;
  mine?: ReactNode;
  theirs?: ReactNode;
  note?: string;
}

function describeChange(
  manifest: Manifest,
  document: Document,
  { command, page, block, theirs, kind }: Change,
): Described {
  const both = kind === "both";
  const named = page && `“${page.collection ? pageName(document, page, manifest) : page.seo.title || page.path}”`;
  switch (command.op) {
    case "site.set":
      return {
        label: pageLabels[command.field]!,
        mine: showValue(command.value),
        theirs: both ? showValue(theirs) : undefined,
      };
    case "site.style": {
      const { label, definition } = describeSiteField(manifest, `style.${command.field}`);
      return {
        label,
        mine: showValue(command.value, definition),
        theirs: both ? showValue(theirs, definition) : undefined,
      };
    }
    case "site.translate":
    case "page.translate": {
      const field = command.op === "page.translate" && command.field === "label" ? "navigation" : command.field;
      const what = describePageField(`@${command.language}.${field}`);
      return {
        label: command.op === "page.translate" ? `${what} of ${named}` : what,
        mine: showValue(command.value),
        theirs: both ? showValue(theirs) : undefined,
      };
    }
    case "site.language": {
      const { language, value } = command;
      const what = value ? (value.visible ? "your visitors can see it" : "hidden from your visitors") : "removed";
      return {
        label: `Language ${languageName(language)}: ${what}`,
        note: both ? "The other person changed it too." : undefined,
      };
    }
    case "site.mainLanguage":
      return {
        label: "The language your texts are written in",
        mine: command.value.label,
        theirs: both ? (theirs as Language).label : undefined,
      };
    case "site.link": {
      const shown = (link?: MenuLink) => (link ? `${link.label} (${link.href})` : "No link");
      return {
        label: "Menu link to another site",
        mine: shown(command.value),
        theirs: both ? shown(theirs as MenuLink | undefined) : undefined,
      };
    }
    case "site.menu":
      return { label: "You changed the menu order", note: both ? "The other person changed it too." : undefined };
    case "site.pages":
      return {
        label: "You changed the order of the entries",
        note: both ? "The other person changed it too." : undefined,
      };
    case "page.show":
      return { label: `${command.visible ? "You showed" : "You hid"}: ${named}`, note: page?.path };
    case "page.insert":
      return { label: `You added the page ${named}`, note: page?.path };
    case "page.remove":
      return {
        label: `You removed the page ${named}`,
        note: both ? "The other person changed it meanwhile." : page?.path,
      };
    case "page.move":
      return { label: `Address of ${named}`, mine: command.path, theirs: both ? String(theirs) : undefined };
    case "page.seo":
      return {
        label: `${pageLabels[command.field]} of ${named}`,
        mine: showValue(command.value),
        theirs: both ? showValue(theirs) : undefined,
      };
    case "page.menu": {
      const shown = (label: unknown) => (label === undefined ? "No link" : String(label));
      return {
        label: `Menu link to ${named}`,
        mine: shown(command.label),
        theirs: both ? shown(theirs) : undefined,
      };
    }
  }
  if (!block) {
    return {
      label: "You changed the order of the sections",
      note: both ? "The other person changed it too." : undefined,
    };
  }
  const { label, summary } = describeBlock(manifest, block);
  switch (command.op) {
    case "field.set": {
      const { label: field, definition } = describeField(manifest, block, command.field);
      return {
        label: `${label}: ${field}`,
        mine: <Value value={command.value} definition={definition} />,
        theirs: both ? <Value value={theirs} definition={definition} /> : undefined,
      };
    }
    case "block.insert":
      return { label: `You added: ${label}`, note: summary };
    case "block.remove":
      return { label: `You removed: ${label}`, note: both ? "The other person changed it meanwhile." : summary };
    default:
      return { label: `${block.visible ? "You showed" : "You hid"}: ${label}`, note: summary };
  }
}

import type { Document, Manifest } from "@inkrivet/client/studio";
import { type Command, linkId, newLink, siteCommands, toLink } from "@inkrivet/editor";
import { Button } from "@inkrivet/ui/components/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@inkrivet/ui/components/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@inkrivet/ui/components/dropdown-menu";
import { FieldDescription, FieldGroup, FieldLegend, FieldSet } from "@inkrivet/ui/components/field";
import { Input } from "@inkrivet/ui/components/input";
import { Textarea } from "@inkrivet/ui/components/textarea";
import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from "lucide-react";
import { type Ref, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { pageName } from "./describe.ts";
import { IconButton } from "./icon-button.tsx";
import { LabeledField } from "./labeled-field.tsx";
import { useChecked } from "./use-checked.ts";

/** Where a link outside the site leads, completed. To a page there is a link of its own. */
function outerAddress(text = ""): string | undefined {
  const href = toLink(text);
  return href && !/^[/#]/.test(href) ? href : undefined;
}

interface SiteFormProps {
  ref: Ref<HTMLFormElement>;
  document: Document;
  manifest: Manifest;
  onSubmit: (commands: Command[]) => void;
}

/** What every page shares: name, menu and footer. */
export function SiteForm({ ref, document, manifest, onSubmit }: SiteFormProps) {
  const [name, setName] = useState(document.globals.name);
  const [footer, setFooter] = useState(document.globals.footer);
  const [links, setLinks] = useState(document.globals.navigation);
  const [announcement, announce] = useState("");
  const menu = useRef<HTMLFieldSetElement>(null);

  const pageOf = (id?: string) => document.pages.find((page) => page.id === id);
  // An entry is linked from its own settings: there may be too many of them for this list.
  const unlinked = document.pages.filter(
    ({ id, collection }) => !collection && !links.some(({ pageId }) => pageId === id),
  );
  const unnamed = links.some(({ label }) => !label.trim());
  const lost = links.some(({ pageId, href }) => !pageId && !outerAddress(href));
  const { tried, onSubmit: submit } = useChecked({ name: !name.trim(), menu: unnamed || lost }, () => {
    const navigation = links.map((link) => ({
      ...link,
      label: link.label.trim(),
      ...(link.pageId ? {} : { href: outerAddress(link.href) }),
    }));
    onSubmit(siteCommands(document, { name: name.trim(), footer: footer.trim(), navigation }));
  });

  /** Already drawn, to focus it before the next key. */
  function replace(
    next: typeof links,
    message: string,
    focus: (rows: HTMLElement[]) => HTMLElement | null | undefined,
  ) {
    flushSync(() => {
      setLinks(next);
      announce(message);
    });
    (focus([...menu.current!.querySelectorAll<HTMLElement>("li")]) ?? menu.current)?.focus();
  }
  function move(from: number, to: number) {
    const next = links.toSpliced(from, 1).toSpliced(to, 0, links[from]!);
    const button = (row?: HTMLElement, side?: string) =>
      row?.querySelector<HTMLElement>(`[data-move=${side}]:not(:disabled)`);
    const side = to < from ? "up" : "down";
    replace(
      next,
      `${links[from]!.label}, position ${to + 1} of ${links.length}`,
      (rows) =>
        // On reaching the end that button is disabled.
        button(rows[to], side) ?? button(rows[to], side === "up" ? "down" : "up"),
    );
  }

  return (
    <form ref={ref} onSubmit={submit} noValidate className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Name, menu and footer</DialogTitle>
        <DialogDescription>Shown on every page. The site changes when you publish.</DialogDescription>
      </DialogHeader>
      <FieldGroup className="gap-6">
        <LabeledField label="Site name" path="name" error={tried && !name.trim() ? "Write a name." : undefined}>
          {(control) => <Input {...control} value={name} onChange={(event) => setName(event.currentTarget.value)} />}
        </LabeledField>

        <FieldSet ref={menu} tabIndex={-1} className="min-w-0 gap-3 outline-none">
          <FieldLegend variant="label" className="mb-3">
            Menu
          </FieldLegend>
          {links.length === 0 && <FieldDescription>The menu has no links.</FieldDescription>}
          <ol aria-label="Menu links" className="grid gap-3">
            {links.map((link, index) => {
              const page = pageOf(link.pageId);
              const outer = !link.pageId;
              const named = link.label.trim() || page?.path || "the link";
              return (
                <li key={linkId(link)} className="flex items-start gap-1">
                  <div className="grid min-w-0 flex-1 gap-1.5">
                    <LabeledField
                      label={`Link ${index + 1}`}
                      path={`navigation.${index}`}
                      hint={
                        page && `Leads to ${page.path}${page.hidden ? ". It is a draft: it does not show yet." : ""}`
                      }
                      error={
                        !page && !outer
                          ? "It leads to a page that does not exist. Remove it."
                          : tried && !link.label.trim()
                            ? "Write what the menu calls it."
                            : undefined
                      }
                    >
                      {(control) => (
                        <Input
                          {...control}
                          value={link.label}
                          onChange={({ currentTarget: { value } }) =>
                            setLinks(links.with(index, { ...link, label: value }))
                          }
                        />
                      )}
                    </LabeledField>
                    {outer && (
                      <LabeledField
                        label="Address"
                        path={`navigation.${index}.href`}
                        error={
                          tried && !outerAddress(link.href)
                            ? "Write a web address, an email or a phone. It cannot be a page of this site."
                            : undefined
                        }
                      >
                        {(control) => (
                          <Input
                            {...control}
                            value={link.href}
                            placeholder="https://…, email or phone"
                            autoCapitalize="none"
                            spellCheck={false}
                            onChange={({ currentTarget: { value } }) =>
                              setLinks(links.with(index, { ...link, href: value }))
                            }
                            onBlur={() => {
                              const href = outerAddress(link.href);
                              if (href && href !== link.href) setLinks(links.with(index, { ...link, href }));
                            }}
                          />
                        )}
                      </LabeledField>
                    )}
                  </div>
                  <div className="mt-6.5 flex">
                    <IconButton
                      type="button"
                      label="Move up"
                      aria-label={`Move ${named} up`}
                      data-move="up"
                      disabled={index === 0}
                      onClick={() => move(index, index - 1)}
                    >
                      <ArrowUp />
                    </IconButton>
                    <IconButton
                      type="button"
                      label="Move down"
                      aria-label={`Move ${named} down`}
                      data-move="down"
                      disabled={index === links.length - 1}
                      onClick={() => move(index, index + 1)}
                    >
                      <ArrowDown />
                    </IconButton>
                    <IconButton
                      type="button"
                      label="Remove from the menu"
                      aria-label={`Remove ${named} from the menu`}
                      onClick={() =>
                        replace(links.toSpliced(index, 1), `${named}, out of the menu`, (rows) =>
                          rows[Math.min(index, rows.length - 1)]?.querySelector("input"),
                        )
                      }
                    >
                      <Trash2 />
                    </IconButton>
                  </div>
                </li>
              );
            })}
          </ol>
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button type="button" variant="outline" className="self-start">
                <Plus /> Add link
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              onCloseAutoFocus={(event) => {
                // When one is chosen, the focus is already on its name.
                if (window.document.activeElement !== window.document.body) event.preventDefault();
              }}
            >
              {unlinked.map((page) => (
                <DropdownMenuItem
                  key={page.id}
                  onSelect={() => {
                    const label = pageName(document, page, manifest);
                    replace([...links, { pageId: page.id, label }], `${label}, in the menu`, (rows) =>
                      rows.at(-1)?.querySelector("input"),
                    );
                  }}
                >
                  {pageName(document, page, manifest)}
                  <span className="ml-auto pl-4 text-xs text-muted-foreground">{page.path}</span>
                </DropdownMenuItem>
              ))}
              {unlinked.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem
                onSelect={() =>
                  replace([...links, newLink()], "New link", (rows) => rows.at(-1)?.querySelector("input"))
                }
              >
                <ExternalLink /> Another site, an email or a phone
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <span role="status" className="sr-only">
            {announcement}
          </span>
        </FieldSet>

        <LabeledField label="Footer" path="footer" hint="For example, your address or your opening hours.">
          {(control) => (
            <Textarea {...control} value={footer} onChange={(event) => setFooter(event.currentTarget.value)} />
          )}
        </LabeledField>
      </FieldGroup>
      {/* In sight even if the menu is long. */}
      <DialogFooter className="sticky -bottom-6 -mx-6 -mb-6 border-t bg-background px-6 py-4">
        <Button type="submit">Save</Button>
      </DialogFooter>
    </form>
  );
}

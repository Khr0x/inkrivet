import type { Document, Manifest } from "@inkrivet/client/studio";
import { countAllMissing, countOutdated, mainLanguage, otherLanguages } from "@inkrivet/editor";
import { Button } from "@inkrivet/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@inkrivet/ui/components/dropdown-menu";
import { cn } from "cn";
import { ChevronDown, Languages, Settings2 } from "lucide-react";

export const textsLeft = (missing: number) => `${missing} ${missing === 1 ? "text" : "texts"} to translate`;

/** Their original changed since the site was published, and they did not. */
const textsToCheck = (outdated: number) => `${outdated} ${outdated === 1 ? "text" : "texts"} to check`;

interface LanguageMenuProps {
  document: Document;
  /** What visitors see, to know what changed. */
  published?: Document | null;
  manifest: Manifest;
  /** The one being written. Without it, the main one. */
  language?: string;
  onLanguage: (language?: string) => void;
  /** To choose which ones the site has. */
  onSetUp: () => void;
}

/** Which language is being written, among those of the site. Nothing if it has only one. */
export function LanguageMenu({ document, published, manifest, language, onLanguage, onSetUp }: LanguageMenuProps) {
  const main = mainLanguage(document);
  const others = otherLanguages(document);
  if (!others.length) return null;
  const current = others.find(({ code }) => code === language) ?? main;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          aria-label={`Language: ${current.label}`}
          title="Language"
          className={cn("gap-1.5 px-2.5 min-[56rem]:px-2", current !== main && "bg-selected shadow-selected")}
        >
          <Languages />
          {/* Without room, the icon alone; what is being translated says it in its form. */}
          <span className="max-[56rem]:hidden">{current.label}</span>
          <ChevronDown className="size-3.5 text-muted-foreground max-[56rem]:hidden" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="min-w-64"
        onCloseAutoFocus={(event) => {
          // A text of the page may already be being written, or the dialog open.
          if (window.document.activeElement !== window.document.body) event.preventDefault();
        }}
      >
        <DropdownMenuLabel>Write in</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={current.code}
          onValueChange={(next) => onLanguage(next === main.code ? undefined : next)}
        >
          <DropdownMenuRadioItem value={main.code}>
            {main.label} <Note>Main</Note>
          </DropdownMenuRadioItem>
          {others.map(({ code, label }) => {
            const missing = countAllMissing(document, manifest, code);
            const outdated = countOutdated(published, document, manifest, code);
            const notes = [missing > 0 && textsLeft(missing), outdated > 0 && textsToCheck(outdated)];
            return (
              <DropdownMenuRadioItem key={code} value={code}>
                {label} <Note>{notes.filter(Boolean).join(", ") || "Complete"}</Note>
              </DropdownMenuRadioItem>
            );
          })}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onSetUp}>
          <Settings2 /> Languages of the site
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export const Note = ({ children }: { children: React.ReactNode }) => (
  <span className="ml-auto pl-4 text-xs text-muted-foreground">{children}</span>
);

/** What visitors will find in each language, before publishing. */
export function LanguagesReview({
  document,
  published,
  manifest,
}: Pick<LanguageMenuProps, "document" | "published" | "manifest">) {
  const main = mainLanguage(document);
  const notes = otherLanguages(document).flatMap(({ code, label, visible }) => {
    const missing = countAllMissing(document, manifest, code);
    const outdated = countOutdated(published, document, manifest, code);
    if (visible) {
      const notes = [
        missing > 0 && `${textsLeft(missing)}. Until then, they show in ${main.label}.`,
        outdated > 0 && `${textsToCheck(outdated)}: they changed in ${main.label} and may no longer say the same.`,
      ];
      const what = notes.filter(Boolean).join(" ") || "everything is translated.";
      return [{ code, text: `${label}: ${what}` }];
    }
    return [{ code, text: `${label}: your visitors cannot see it yet. Turn it on in “Languages”.` }];
  });
  if (!notes.length) return null;
  return (
    <section className="grid gap-1">
      <h3 className="font-medium">Languages</h3>
      {notes.map(({ code, text }) => (
        <p key={code} className="text-muted-foreground">
          {text}
        </p>
      ))}
    </section>
  );
}

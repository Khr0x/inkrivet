import type { Draft, Issue, Manifest, SavedSection, SessionInfo } from "@inkrivet/client/studio";
import {
  type Collection,
  type Command,
  type Language,
  type Place,
  blockAt,
  copyBlock,
  findPiece,
  hasChanges,
  isBlank,
  languagesOf,
  mainLanguage,
  newBlock,
  otherLanguages,
  setLevel,
  withLevel,
} from "@inkrivet/editor";
import { AREAS, type Area, type Piece, type RichText, areaOf, fieldIn, pathIn, splitField } from "@inkrivet/sdk/schema";
import { Button } from "@inkrivet/ui/components/button";
import { SidebarProvider } from "@inkrivet/ui/components/sidebar";
import { useIsMobile } from "@inkrivet/ui/hooks/use-mobile";
import { cn } from "cn";
import { LogOut, PencilLine, Plus } from "lucide-react";
import { type CSSProperties, useCallback, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { useStore } from "zustand";
import { BlockForm, linksFrom } from "./block-form.tsx";
import { Canvas, type Sheet, type Touch } from "./canvas.tsx";
import { pageCommands, sectionCommands } from "./commands.ts";
import { Conflict } from "./conflict.tsx";
import { EntriesDialog } from "./entries-dialog.tsx";
import {
  AREA_NAMES,
  type Block,
  type Page,
  type Tab,
  definitionOf,
  describeBlock,
  describePiece,
  firstOption,
  locate,
  pageName,
  rowOf,
  wordsAt,
} from "./describe.ts";
import { History } from "./history.tsx";
import { IconButton } from "./icon-button.tsx";
import { Inbox } from "./inbox.tsx";
import { Library } from "./library.tsx";
import { type Look, paint, selectorOf, siteStyles } from "./look.ts";
import { markHints, markMissing, missingAfter, placeOf } from "./page-texts.ts";
import { PageDialog, type PageTask } from "./page-dialog.tsx";
import type { PageActions } from "./page-list.tsx";
import { pieceCommands } from "./piece-actions.tsx";
import { Publish } from "./publish.tsx";
import { navigate, pathTo, useRoute } from "./route.ts";
import { RowTools } from "./row-tools.tsx";
import { SaveSection } from "./save-section.tsx";
import { SaveProblem } from "./save-status.tsx";
import { SectionTools } from "./section-actions.tsx";
import { Sections } from "./sections.tsx";
import { SignInAgain, useSignOut } from "./sign-out.tsx";
import { usePublished, useUnread } from "./site-state.ts";
import { SpaceTools } from "./space-tools.tsx";
import { STYLE_TITLE, StyleForm } from "./style-form.tsx";
import { TextEditor } from "./text-editor.tsx";
import { LanguageMenu } from "./languages.tsx";
import { TranslationForm, wordToStore } from "./translation-form.tsx";
import { Toolbar } from "./toolbar.tsx";
import type { Device } from "./use-board.ts";
import { useEditor } from "./use-editor.ts";
import { useFocus } from "./use-focus.ts";
import { useSaved } from "./use-saved.ts";
import { useUndo } from "./use-undo.ts";

interface StudioProps {
  session: SessionInfo;
  manifest: Manifest;
  draft: Draft;
  onSignedOut: () => void;
}

/** In the address, in the place of the section. */
const STYLE = "style";

const levelOf = (text: RichText) => (typeof text === "string" ? undefined : text.level);

/** In another language, with the level of the original also while it is empty. */
function wordOver(word: RichText | undefined, original: RichText): RichText {
  const level = levelOf(original);
  return level && isBlank(word) ? { level, runs: [] } : withLevel(word ?? "", original);
}

/** The panel: which page and section are open, and which dialog. The rest is in each piece. */
export function Studio({ session, manifest, draft, onSignedOut }: StudioProps) {
  const editor = useEditor(draft);
  const state = useStore(editor.store);
  const [pageId, blockId, pieceId] = useRoute();
  const isMobile = useIsMobile();
  const [device, setDevice] = useState<Device>("desktop");
  /** Without tools: only the page, with its links. */
  const [viewing, setViewing] = useState(false);
  /** Position of the section to be added, with the library open. */
  const [adding, setAdding] = useState<number>();
  /** Section to be kept, while its name is asked for. */
  const [saving, setSaving] = useState<Block>();
  /** Page to be added, or whose settings are open. */
  const [task, setTask] = useState<PageTask>();
  /** Collection whose entries are all listed. */
  const [listing, setListing] = useState<Collection>();
  const [browsing, setBrowsing] = useState(false);
  const [reading, setReading] = useState(false);
  const [announcement, announce] = useState("");
  const [published, refreshPublished] = usePublished();
  // Messages are personal data: whoever only edits does not read them.
  const canRead = session.role !== "editor";
  const [unread, setUnread] = useUnread(canRead);
  const form = useRef<HTMLElement>(null);
  const focus = useFocus(form, pieceId ?? blockId);
  /** The text being written on the page, and where it was pressed. */
  const [writing, setWriting] = useState<{ blockId: string; field: string; at?: Touch }>();
  /** Something is being dragged on the page. */
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>("content");
  /** The one being translated to. Without it, the main one is written, with its design. */
  const [chosenLanguage, setLanguage] = useState<string>();
  // The site may no longer have it.
  const translating = otherLanguages(state.document).find(({ code }) => code === chosenLanguage);
  const language = translating?.code;
  const undo = useUndo({ editor, show: showUndone, announce });
  const leaving = useSignOut(editor, onSignedOut);
  const saved = useSaved(() => {
    setAdding(undefined);
    setSaving(undefined);
    editor.expire();
  });

  const page = state.document.pages.find(({ id }) => id === pageId) ?? state.document.pages[0];
  // On mobile, without a chosen section the page shows; on desktop, the first section does too.
  const chosen = page?.blocks.find(({ id }) => id === blockId);
  /** The header or the footer, if it is open instead of a section. */
  const area = AREAS.find((area) => area === blockId);
  const [siteStyle] = useState(() => siteStyles(manifest));
  /** The options of what is open instead of a section, which may also be how the whole site looks. */
  const styling = useMemo(
    () =>
      area ? siteStyles(manifest, area) : blockId === STYLE && Object.keys(siteStyle).length ? siteStyle : undefined,
    [manifest, area, blockId, siteStyle],
  );
  const block = styling ? undefined : (chosen ?? page?.blocks[0]);
  /** Chosen, and not only what there is to show. */
  const opened = !!chosen || !!styling;

  /**
   * Goes to the page, the section or what is inside its columns, and puts the focus on the
   * field, if given. `quiet`: from anywhere, the focus stays where it was.
   */
  function show({ pageId, blockId, field }: Partial<Place>, { quiet = false } = {}) {
    const { document } = editor.store.getState();
    if (!pageId) return;
    if (!blockId) {
      const exists = document.pages.some(({ id }) => id === pageId);
      const here = page?.id === pageId;
      if (exists && !here) navigate(pathTo(pageId));
      // The one that no longer exists does not leave its address in sight.
      if (!exists && here) navigate(pathTo(), { replace: true });
      return;
    }
    const block = blockAt(document, pageId, blockId);
    if (!block) return;
    // `items.0.name` is in the tab of `items`.
    const { path, tab, piece, definition, language } = locate(manifest, block, field ?? "");
    flushSync(() => {
      setViewing(false);
      // `@es.title` is written in Spanish, and `title` in the main one. A whole piece, in any, and
      // the design can be undone from any.
      if (definition && !(quiet && tab === "style")) chooseLanguage(language);
      if (tab && !quiet) setTab(tab);
      navigate(pathTo(pageId, blockId, ...(piece ? [piece.id] : [])));
    });
    if (field && !quiet) focus.field(definition ? fieldIn(path, language) : path);
  }

  function chooseLanguage(next?: string) {
    if (next === language) return;
    setLanguage(next);
    setWriting(undefined);
  }

  function showUndone(place: Place) {
    const { blockId, field = "" } = place;
    const spoken = splitField(field).language;
    const block = blockAt(editor.store.getState().document, place.pageId, blockId ?? "");
    const same =
      writing &&
      block &&
      blockId === writing.blockId &&
      spoken === language &&
      pathOf(block, field) === pathOf(block, writing.field);
    if (!same) setWriting(undefined);
    show(place, { quiet: true });
  }
  const pathOf = (block: Block, field: string) => locate(manifest, block, field).path;

  /** What a text of the page says in another language. */
  function wordAt(block: Block, field: string, language: string) {
    const { path } = locate(manifest, block, field);
    return wordsAt(block, path, language) as RichText | undefined;
  }

  /** The rule of a field, if it is a text. */
  function textRule(blockId: string, field = "") {
    const block = page?.blocks.find(({ id }) => id === blockId);
    const rule = block && locate(manifest, block, field).definition?.rule;
    return rule?.kind === "text" ? rule : undefined;
  }

  /** Without it, what was touched is a whole piece. */
  function fieldOf(blockId: string, field: string) {
    const block = page?.blocks.find(({ id }) => id === blockId);
    return block && locate(manifest, block, field).definition;
  }

  /** Something on the page was touched. Texts are written right there. */
  function touch(blockId: string, field?: string, at?: Touch) {
    const rule = isMobile || !field ? undefined : textRule(blockId, field);
    if (field && rule && (rule.format || at?.words)) return write(blockId, field, at);
    // In another language only the words are written, in its form.
    const place = field && (fieldOf(blockId, field) ? fieldIn(field, language) : field);
    show({ pageId: page?.id, blockId, field: place });
    setWriting(undefined);
  }

  /** Starts writing a text of the page, in the language it shows unless another one is given. */
  function write(blockId: string, field: string, at?: Touch, code = language) {
    const spoken = code === mainLanguage(state.document).code ? undefined : code;
    // On the way to another section nothing is being written, but its page must not be loaded again.
    flushSync(() => setBusy(true));
    show({ pageId: page?.id, blockId, field: fieldIn(field, spoken) }, { quiet: true });
    // After the section takes the focus.
    setWriting({ blockId, field, at });
    setBusy(false);
  }

  /** From a text to the next one that is not translated, if there is one. */
  function translateNext({ view }: Sheet) {
    const [next] = missingAfter(view);
    if (!next) return false;
    const { blockId, field } = placeOf(next);
    write(blockId, field);
    return true;
  }

  function openLibrary(index: number) {
    focus.remember();
    // Someone else may have saved another one.
    void saved.refresh();
    setAdding(index);
  }
  function openSave(block: Block) {
    focus.remember();
    setSaving(block);
  }
  function addSaved({ block }: SavedSection) {
    const definition = definitionOf(manifest, block)!;
    const copy = copyBlock(block, definition, page!.blocks, manifest);
    sections!.insert({ ...copy, visible: true }, adding!);
    focus.afterwards(focus.heading);
    setAdding(undefined);
  }
  function openTask(next: PageTask) {
    focus.remember();
    void refreshPublished();
    setTask(next);
  }
  const openLanguages = () => openTask({ op: "languages" });
  /** How the whole site looks, or its header or its footer. */
  function openStyle(area?: Area) {
    setViewing(false);
    setWriting(undefined);
    if (page) navigate(pathTo(page.id, area ?? STYLE));
  }
  function chooseStyle(field: string, value: string) {
    // The first option is how the site looks without choosing: going back to it leaves no change.
    const next = value === firstOption(manifest.style![field]!.rule) ? undefined : value;
    const { style } = editor.store.getState().document;
    if (page && next !== style?.[field]) editor.change({ pageId: page.id }, { op: "site.style", field, value: next });
  }
  function openHistory() {
    focus.remember();
    // What gets compared is the last thing written.
    void editor.flush();
    void refreshPublished();
    setBrowsing(true);
  }
  function openInbox() {
    focus.remember();
    setReading(true);
  }

  const sections = page && sectionCommands({ editor, manifest, page, block, isMobile, undo, focus, show, announce });
  const actions = sections && { ...sections, add: openLibrary, save: openSave };
  const place = page && block && { pageId: page.id, blockId: block.id };
  const row = block && rowOf(manifest, block);
  const piece = pieceId && row ? findPiece(row.columns, pieceId)?.piece : undefined;
  /** The styles of the section, or of something inside its columns. */
  function lookOf(block: Block, pieceId?: string): Look {
    const at = pieceId ? locate(manifest, block, pieceId) : undefined;
    const known = at?.piece ? describePiece(row!.definitions, at.piece).definition : definitionOf(manifest, block);
    return {
      owner: { blockId: block.id, pieceId },
      fields: known?.fields ?? {},
      values: at?.piece?.props ?? block.props,
      onChoose: (name, value) =>
        editor.edit({ pageId: page!.id, blockId: block.id, field: at ? `${at.path}.${name}` : name }, value),
    };
  }
  /** Those of the header or the footer, with the names they have there. */
  function lookOfArea(area: Area): Look {
    const names = new Map(Object.keys(styling ?? {}).map((field) => [areaOf(field).name, field]));
    const named = <Value,>(from?: Record<string, Value>) =>
      Object.fromEntries([...names].flatMap(([name, field]) => (from?.[field] ? [[name, from[field]]] : [])));
    return {
      owner: { area },
      fields: named(styling),
      values: named(state.document.style),
      onChoose: (name, value) => chooseStyle(names.get(name)!, value),
    };
  }
  const look = area ? lookOfArea(area) : block && lookOf(block);
  const { style } = state.document;
  const dress = useCallback(
    (view: Document) => {
      if (page) paint(view, manifest, style, page);
      if (page) markHints(view, manifest, page, !language);
      if (page && language) markMissing(view, manifest, page, language);
    },
    [manifest, style, page, language],
  );
  const pieces = place && row && pieceCommands({ editor, place, row, open: piece, undo, focus, show, announce });
  const openPiece = (piece?: Piece) => show({ ...place, field: piece?.id }, { quiet: true });
  const pageActions: PageActions = {
    ...pageCommands({ editor, manifest, page, undo, announce }),
    add: (source) => openTask({ op: "new", source }),
    addEntry: (collection, source) => openTask({ op: "entry", collection, source }),
    settings: (page) => openTask({ op: "settings", page }),
    browse(collection) {
      focus.remember();
      setListing(collection);
    },
  };

  function submitTask(commands: Command[], target?: Page) {
    const { document } = editor.store.getState();
    // While the dialog was open, another version without it may have arrived.
    const isNew = target && !document.pages.some(({ id }) => id === target.id);
    // What belongs to the whole site is undone without leaving where you are.
    editor.change({ pageId: target?.id ?? page?.id ?? "" }, ...commands);
    if (isNew) {
      setViewing(false);
      navigate(pathTo(target.id));
      focus.afterwards(focus.fallback);
    }
    setTask(undefined);
  }

  function restored(version: string) {
    setBrowsing(false);
    setViewing(false);
    // The open page may not be in that version.
    show({ pageId: page?.id });
    const id = toast.success("Version restored", {
      description: `Your draft is now like the site from ${version}. Publish it so your visitors see it.`,
      action: undo.action,
    });
    undo.untilNextChange(id);
  }

  /** Goes to what prevents publishing. */
  function goTo(issue: Issue) {
    if (issue.blockId) return show(issue);
    chooseLanguage();
    if (issue.field.startsWith("globals.")) {
      // `globals.navigation.2.label` is the third link.
      return openTask({ op: "site", field: issue.field.split(".").slice(1, 3).join(".") });
    }
    if (issue.field.startsWith("style.")) {
      flushSync(() => openStyle(areaOf(issue.field.slice("style.".length)).area));
      return focus.field(issue.field);
    }
    const page = editor.store.getState().document.pages.find(({ id }) => id === issue.pageId);
    if (page) openTask({ op: "settings", page, field: issue.field.replace("seo.", "") });
  }

  function follow(link: URL) {
    const spoken = otherLanguages(state.document).find(({ code }) => link.pathname.split("/")[1] === code)?.code;
    const target = state.document.pages.find(({ path }) => pathIn(path, spoken) === link.pathname);
    if (link.origin === location.origin && target) {
      chooseLanguage(spoken);
      navigate(pathTo(target.id));
    } else toast.info("In the preview only links to pages of the site can be followed.");
  }

  /** Whether there is something visitors do not see yet; `undefined` if unknown. */
  const unpublished = useMemo(
    () => (published === undefined ? undefined : hasChanges(published, state.document)),
    [published, state.document],
  );
  const site = state.document.globals.name;
  const name = page ? pageName(state.document, page, manifest) : site;
  // `undefined` while unknown.
  const isPublic =
    published === undefined ? undefined : !!published?.pages.some(({ path, hidden }) => path === page?.path && !hidden);
  const editing = !viewing && (!!block || !!styling);
  const rule =
    editing && block && !isMobile && writing?.blockId === block.id ? textRule(block.id, writing.field) : undefined;
  const text = rule && block && writing ? locate(manifest, block, writing.field) : undefined;
  const original = (text?.value as RichText | undefined) ?? "";
  const word = language && writing && block ? wordAt(block, writing.field, language) : undefined;
  const shownText = language ? wordOver(word, original) : original;
  /** The languages the text can be written in, and whether it already is. */
  function spokenIn(block: Block, field: string) {
    const [main, ...others] = languagesOf(state.document) as [Language, ...Language[]];
    if (!others.length) return undefined;
    const noted = others.map(({ code, label }) => {
      return { code, label, note: isBlank(wordAt(block, field, code)) ? "To translate" : "Translated" };
    });
    return [{ ...main, note: "Main" }, ...noted];
  }
  const isShown = (language?: string) =>
    !language || !!(published && otherLanguages(published).some(({ code, visible }) => code === language && visible));
  const heading =
    !editing || (isMobile && !opened)
      ? name
      : block
        ? describeBlock(manifest, block).label
        : area
          ? AREA_NAMES[area]
          : STYLE_TITLE;
  return (
    <SidebarProvider
      defaultOpen={innerWidth >= 1024}
      className="h-dvh min-h-0 flex-col"
      style={{ "--sidebar-width": "15rem", "--header-height": "3.5rem" } as CSSProperties}
    >
      <title>{`${heading} · ${site}`}</title>
      <Toolbar
        editor={editor}
        undo={undo}
        site={site}
        name={name}
        unpublished={unpublished}
        onBack={opened ? () => navigate(pathTo(page!.id)) : undefined}
        device={device}
        onDevice={setDevice}
        viewing={viewing}
        onViewing={setViewing}
        languages={
          <LanguageMenu
            document={state.document}
            published={published}
            manifest={manifest}
            language={language}
            onLanguage={chooseLanguage}
            onSetUp={openLanguages}
          />
        }
      >
        <Publish
          editor={editor}
          manifest={manifest}
          role={session.role}
          unpublished={unpublished}
          path={pathIn(page?.path ?? "/", translating?.visible ? language : undefined)}
          onLocate={goTo}
          onPublished={refreshPublished}
        />
      </Toolbar>
      <div className="flex min-h-0 flex-1">
        {!viewing && (
          <Sections
            document={state.document}
            manifest={manifest}
            page={page}
            chosen={chosen}
            block={block}
            area={area}
            actions={actions}
            pageActions={pageActions}
            publicPath={page && pathIn(page.path, isShown(language) ? language : undefined)}
            isPublic={isPublic}
            onSite={() => openTask({ op: "site" })}
            onLanguages={openLanguages}
            onStyle={Object.keys(siteStyle).length && page ? () => openStyle() : undefined}
            styling={!!styling && !area}
            onHistory={openHistory}
            onInbox={canRead ? openInbox : undefined}
            unread={unread}
          >
            <span className="truncate" title={session.email}>
              {session.email}
            </span>
            <IconButton label="Sign out" onClick={leaving.signOut}>
              <LogOut />
            </IconButton>
          </Sections>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Next to the sidebar, which would cover it. */}
          <SaveProblem editor={editor} />
          <main className={cn("flex min-h-0 flex-1", styling && "max-md:flex-col")}>
            {(!editing || (isMobile && !opened)) && <h1 className="sr-only">{name}</h1>}
            {page && actions && (
              <Canvas
                key={`${page.id} ${language}`}
                language={language}
                page={page}
                name={name}
                revision={state.revision}
                signedOut={state.status === "signedOut"}
                device={isMobile ? undefined : device}
                loose={!isMobile && !viewing}
                paint={dress}
                selected={isMobile && !area ? undefined : look?.owner}
                // While its text is written, that is what is outlined.
                busy={busy}
                piece={text ? undefined : piece?.id}
                onSelect={viewing ? undefined : touch}
                onArea={openStyle}
                onLink={follow}
                onKeyDown={undo.onKeyDown}
                onExpired={editor.expire}
                tools={
                  editing && look && !isMobile
                    ? (box, sheet) => (
                        <>
                          <SpaceTools key={selectorOf(look.owner)} sheet={sheet} look={look} onBusy={setBusy} />
                          {block && piece && (
                            <SpaceTools key={piece.id} sheet={sheet} look={lookOf(block, piece.id)} onBusy={setBusy} />
                          )}
                          {block && row && pieces && (
                            <RowTools
                              key={block.id}
                              sheet={sheet}
                              blockId={block.id}
                              row={row}
                              piece={piece}
                              writing={!!text}
                              actions={pieces}
                              open={openPiece}
                              onBusy={setBusy}
                              onDrag={() => setWriting(undefined)}
                            />
                          )}
                          {block && (
                            <SectionTools manifest={manifest} page={page} block={block} actions={actions} box={box} />
                          )}
                        </>
                      )
                    : undefined
                }
                writer={
                  writing && rule && block && text
                    ? (sheet) => (
                        <TextEditor
                          key={`${writing.blockId} ${writing.field}`}
                          sheet={sheet}
                          {...writing}
                          label={text.definition?.label ?? ""}
                          value={shownText}
                          format={rule.format}
                          links={linksFrom(state.document, page, manifest)}
                          look={lookOf(block, text.piece?.id)}
                          original={language ? original : undefined}
                          languages={spokenIn(block, writing.field)}
                          language={language ?? mainLanguage(state.document).code}
                          onLanguage={(code) => write(block.id, writing.field, undefined, code)}
                          onNext={language ? translateNext : undefined}
                          onChange={(value, options) => {
                            const place = { pageId: page.id, blockId: block.id };
                            if (!language) return editor.edit({ ...place, field: text.path }, value, options);
                            // The level is part of the design, which every language shares.
                            if (levelOf(value) !== levelOf(shownText)) {
                              const { levels } = rule.format!;
                              return editor.edit(
                                { ...place, field: text.path },
                                setLevel(original, levelOf(value) ?? levels[0]!, levels),
                              );
                            }
                            editor.edit({ ...place, field: fieldIn(text.path, language) }, wordToStore(value), options);
                          }}
                          onLeave={() => setWriting(undefined)}
                          onDone={() =>
                            show({ pageId: page.id, blockId: block.id, field: fieldIn(writing.field, language) })
                          }
                        />
                      )
                    : undefined
                }
                className={cn(editing && chosen && "max-md:hidden")}
              >
                {!viewing && !page.blocks.length && (
                  <div className="pointer-events-none absolute inset-0 grid place-content-center p-4">
                    {/* It covers part of the header and the footer, which are all the page has. */}
                    <div className="pointer-events-auto grid justify-items-center gap-3 rounded-xl border bg-card p-6 text-center shadow-lg">
                      <p className="font-medium">This page is empty</p>
                      <Button data-first-section onClick={() => openLibrary(0)}>
                        <Plus /> Add the first section
                      </Button>
                    </div>
                  </div>
                )}
              </Canvas>
            )}
            {editing && page && styling && (
              // On mobile the page stays in sight, above. `relative`: what is hidden inside scrolls with it.
              <section
                ref={form}
                aria-label={area ? AREA_NAMES[area] : STYLE_TITLE}
                className="relative w-full overflow-y-auto bg-card max-md:h-3/5 max-md:shrink-0 max-md:border-t md:w-80 md:shrink-0 md:border-l"
              >
                <StyleForm
                  editor={editor}
                  area={area}
                  options={styling}
                  onChoose={chooseStyle}
                  onClose={() => {
                    flushSync(() => navigate(pathTo(page.id)));
                    focus.fallback();
                  }}
                >
                  {area && (
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => openTask({ op: "site", field: area === "footer" ? "footer" : "name" })}
                    >
                      <PencilLine /> {area === "footer" ? "Edit its text" : "Edit the name and the menu"}
                    </Button>
                  )}
                </StyleForm>
              </section>
            )}
            {editing && page && block && actions && (
              <section
                ref={form}
                aria-label="Section settings"
                className={cn(
                  "relative w-full overflow-y-auto border-l bg-card md:w-80 md:shrink-0",
                  !chosen && "max-md:hidden",
                )}
              >
                {translating ? (
                  <TranslationForm
                    key={`${block.id} ${language}`}
                    editor={editor}
                    manifest={manifest}
                    page={page}
                    block={block}
                    piece={piece}
                    onBack={() => openPiece()}
                    language={translating}
                    published={published}
                    writing={text?.path}
                  />
                ) : (
                  <BlockForm
                    key={block.id}
                    editor={editor}
                    manifest={manifest}
                    page={page}
                    block={block}
                    actions={actions}
                    pieces={pieces}
                    piece={piece}
                    onPiece={openPiece}
                    tab={tab}
                    onTab={setTab}
                    onShowPage={() => {
                      pageActions.toggle(page);
                      // The button goes away with the notice.
                      focus.heading();
                    }}
                  />
                )}
              </section>
            )}
          </main>
        </div>
      </div>

      <span role="status" className="sr-only">
        {announcement}
      </span>
      <Library
        manifest={manifest}
        saved={saved}
        open={adding !== undefined}
        onClose={() => setAdding(undefined)}
        onClosed={focus.restore}
        onChoose={(definition) => {
          const block = newBlock(definition);
          sections!.insert(block, adding!);
          // Where to start writing, and not its anchor.
          const names = Object.entries(definition.fields);
          const [field] = names.find(([, { rule }]) => rule.kind === "text") ?? names[0] ?? [];
          focus.afterwards(() => show({ pageId: page!.id, blockId: block.id, field }));
          setAdding(undefined);
        }}
        onChooseSaved={addSaved}
      />
      <SaveSection
        manifest={manifest}
        block={saving}
        onClose={() => setSaving(undefined)}
        onClosed={focus.restore}
        onSaved={(section) => {
          saved.setSections((all) => [section, ...all]);
          setSaving(undefined);
          toast.success(`Saved “${section.name}”`, { description: "Add it to any page from “Add section”." });
        }}
        onExpired={saved.onExpired}
      />
      <PageDialog
        document={state.document}
        manifest={manifest}
        published={published}
        language={translating}
        task={task}
        onClose={() => setTask(undefined)}
        onClosed={focus.restore}
        onSubmit={submitTask}
      />
      <EntriesDialog
        document={state.document}
        manifest={manifest}
        collection={listing}
        onClose={() => setListing(undefined)}
        onClosed={focus.restore}
        onChoose={(entry) => {
          setListing(undefined);
          navigate(pathTo(entry.id));
          focus.afterwards(focus.fallback);
        }}
        onAdd={(collection) => {
          setListing(undefined);
          // This one has to finish closing, or it would take the focus from the next.
          focus.afterwards(() => pageActions.addEntry(collection));
        }}
      />
      <History
        editor={editor}
        manifest={manifest}
        role={session.role}
        published={published}
        device={device}
        language={language}
        pageId={page?.id ?? ""}
        open={browsing}
        onClose={() => setBrowsing(false)}
        onClosed={focus.restore}
        onRestored={restored}
      />
      <Inbox
        open={reading}
        isOwner={session.role === "owner"}
        onClose={() => setReading(false)}
        onClosed={focus.restore}
        onUnread={setUnread}
        onExpired={() => {
          setReading(false);
          editor.expire();
        }}
      />
      {state.status === "conflict" && <Conflict editor={editor} manifest={manifest} />}
      <SignInAgain editor={editor} email={session.email} />
      {leaving.dialog}
    </SidebarProvider>
  );
}

import type { Document, Manifest } from "@inkrivet/client/studio";
import { type Collection, collectionOf, entriesOf } from "@inkrivet/editor";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@inkrivet/ui/components/dropdown-menu";
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@inkrivet/ui/components/sidebar";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Copy,
  Ellipsis,
  Eye,
  EyeOff,
  File,
  FileText,
  Files,
  type LucideIcon,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import { cn } from "cn";
import { useState } from "react";
import { type Page, pageName } from "./describe.ts";
import { NavLink } from "./nav-link.tsx";
import { pathTo } from "./route.ts";

/** What can be done with the pages of the site. */
export interface PageActions {
  /** Asks for the details of a new one, with the sections of another if given. */
  add: (source?: Page) => void;
  /** The same, of a collection. */
  addEntry: (collection: Collection, source?: Page) => void;
  settings: (page: Page) => void;
  remove: (page: Page) => void;
  /** Whether visitors can see it. */
  toggle: (page: Page) => void;
  /** An entry, among those of its collection. */
  move: (page: Page, to: number) => void;
  /** All the entries of a collection, to find one. */
  browse: (collection: Collection) => void;
}

/** The button is already inside a gray or orange row: it darkens to stand out from both. */
export const ACTION =
  "top-1/2! w-6 -translate-y-1/2 text-muted-foreground transition-colors hover:bg-foreground/8 data-[state=open]:bg-foreground/8 data-[state=open]:text-foreground";

interface PagesProps {
  document: Document;
  manifest: Manifest;
  /** The open one. */
  page?: Page;
  actions: PageActions;
}

/** Those shown without asking for the rest. */
const FIRST = 5;

/** The entries of a collection, in the order of the site. */
export function EntryGroup({ collection, ...pages }: PagesProps & { collection: Collection }) {
  const { document, page, actions } = pages;
  const { label, item, name } = collection;
  const folding = useFolded(name);
  const entries = entriesOf(document, collection);
  // The open one is always in sight.
  const shown = entries.filter((entry, index) => index < FIRST || entry === page);
  return (
    <SidebarGroup>
      <GroupHeader
        {...folding}
        icon={Files}
        title={label}
        add={`Add ${item.toLowerCase()}`}
        onAdd={() => actions.addEntry(collection)}
      />
      <SidebarGroupContent hidden={folding.folded}>
        <SidebarMenu aria-label={label}>
          {shown.map((entry) => (
            <PageItem key={entry.id} {...pages} item={entry} siblings={entries} />
          ))}
          {entries.length > shown.length && (
            <SidebarMenuItem>
              <SidebarMenuButton className="h-8 pl-3 text-muted-foreground" onClick={() => actions.browse(collection)}>
                See all ({entries.length})
              </SidebarMenuButton>
            </SidebarMenuItem>
          )}
        </SidebarMenu>
        {entries.length === 0 && <p className="px-3 py-1 text-sm text-muted-foreground">There is nothing here yet.</p>}
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

/** `siblings`: the entries of its collection. */
export function PageItem({
  document,
  manifest,
  page,
  actions,
  item,
  siblings,
}: PagesProps & { item: Page; siblings?: Page[] }) {
  const name = pageName(document, item, manifest);
  const collection = collectionOf(manifest, item);
  const position = siblings?.indexOf(item) ?? 0;
  const last = (siblings?.length ?? 0) - 1;
  return (
    <SidebarMenuItem>
      <NavLink path={pathTo(item.id)} active={item === page} title={item.path} className="gap-3 pl-3">
        {collection ? <FileText /> : <File />}
        <span className="truncate">{name}</span>
        {item.hidden && <span className="ml-auto shrink-0 text-xs text-muted-foreground">Draft</span>}
      </NavLink>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <SidebarMenuAction aria-label={`Actions for the page ${name}`} className={ACTION}>
            <Ellipsis />
          </SidebarMenuAction>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          onCloseAutoFocus={(event) => {
            // The action may have taken the focus elsewhere.
            if (window.document.activeElement !== window.document.body) event.preventDefault();
          }}
        >
          {item.path !== "/" && (
            <DropdownMenuItem onSelect={() => actions.toggle(item)}>
              {item.hidden ? <Eye /> : <EyeOff />} {item.hidden ? "Show on the site" : "Hide from the site"}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => actions.settings(item)}>
            <Settings2 /> {collection ? "Address and search engines" : "Name and address"}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => (collection ? actions.addEntry(collection, item) : actions.add(item))}>
            <Copy /> Duplicate
          </DropdownMenuItem>
          {/* With a date, that is what sorts them. */}
          {collection && !collection.date && (
            <>
              <DropdownMenuItem disabled={position === 0} onSelect={() => actions.move(item, position - 1)}>
                <ArrowUp /> Move up
              </DropdownMenuItem>
              <DropdownMenuItem disabled={position === last} onSelect={() => actions.move(item, position + 1)}>
                <ArrowDown /> Move down
              </DropdownMenuItem>
            </>
          )}
          {/* Without a home page, the site would have no entrance. */}
          {item.path !== "/" && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => actions.remove(item)}>
                <Trash2 /> Remove
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </SidebarMenuItem>
  );
}

/** Whether a list is folded, which this browser remembers. */
export function useFolded(name: string) {
  const key = `inkrivet:folded:${name}`;
  const [folded, setFolded] = useState(() => localStorage.getItem(key) === "yes");
  function onFold() {
    if (folded) localStorage.removeItem(key);
    else localStorage.setItem(key, "yes");
    setFolded(!folded);
  }
  return { folded, onFold };
}

interface GroupHeaderProps {
  icon: LucideIcon;
  title: string;
  add: string;
  onAdd: () => void;
  folded?: boolean;
  /** Without it, the list is always open. */
  onFold?: () => void;
}

const HEADER = "mb-0.5 h-8 gap-3 text-sm font-semibold text-sidebar-foreground";

export const GroupHeader = ({ icon: Icon, title, add, onAdd, folded, onFold }: GroupHeaderProps) => (
  <>
    {onFold ? (
      <SidebarGroupLabel asChild className={cn(HEADER, "transition-colors hover:bg-sidebar-accent/60")}>
        <button type="button" aria-expanded={!folded} onClick={onFold}>
          <Icon /> {title}
          <ChevronDown
            aria-hidden
            className={cn("-ml-1.5 size-3.5! text-muted-foreground transition-transform", folded && "-rotate-90")}
          />
        </button>
      </SidebarGroupLabel>
    ) : (
      <SidebarGroupLabel className={HEADER}>
        <Icon /> {title}
      </SidebarGroupLabel>
    )}
    <SidebarGroupAction title={add} className="top-2.5 right-2.5 w-7 transition-colors" onClick={onAdd}>
      <Plus /> <span className="sr-only">{add}</span>
    </SidebarGroupAction>
  </>
);

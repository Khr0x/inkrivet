import {
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import type { Document, Manifest } from "@inkrivet/client/studio";
import type { Area } from "@inkrivet/sdk/schema";
import { Badge } from "@inkrivet/ui/components/badge";
import { Button } from "@inkrivet/ui/components/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarSeparator,
  useSidebar,
} from "@inkrivet/ui/components/sidebar";
import { cn } from "cn";
import {
  Ellipsis,
  ExternalLink,
  EyeOff,
  File,
  GripVertical,
  History,
  Inbox,
  Languages,
  Layers,
  type LucideIcon,
  Palette,
  PanelsTopLeft,
} from "lucide-react";
import { type ReactNode, useRef } from "react";
import { flushSync } from "react-dom";
import { AREA_NAMES, type Block, type Page, describeBlock, fixedSections, iconOf } from "./describe.ts";
import { pathTo } from "./route.ts";
import { NavLink } from "./nav-link.tsx";
import { ACTION, EntryGroup, GroupHeader, type PageActions, PageItem, useFolded } from "./page-list.tsx";
import { type SectionActions, SectionMenu } from "./section-actions.tsx";
import { AREA_ICONS, STYLE_TITLE } from "./style-form.tsx";

/** What is open among the parts of the page. */
const CHOSEN =
  "data-[active=true]:bg-selected data-[active=true]:shadow-selected data-[active=true]:[&>svg:first-child]:text-selected-foreground";

interface SectionsProps {
  document: Document;
  manifest: Manifest;
  page?: Page;
  chosen?: Block;
  block?: Block;
  /** The header or the footer, if that is what is open. */
  area?: Area;
  /** Whether there is an open page. */
  actions?: SectionActions;
  pageActions: PageActions;
  /** The page as visitors see it, in the language being written if they can. */
  publicPath?: string;
  /** Whether its visitors can already see it; `undefined` if unknown. */
  isPublic?: boolean;
  /** Name, menu and footer. */
  onSite: () => void;
  onLanguages: () => void;
  /** How the whole site looks, if it offers any option. */
  onStyle?: () => void;
  /** It is open. */
  styling: boolean;
  onHistory: () => void;
  /** Messages from visitors, if the account can read them. */
  onInbox?: () => void;
  unread: number;
  /** The account. */
  children: ReactNode;
}

/** Left panel: pages of the site and sections of the open one. */
export function Sections({
  document,
  manifest,
  page,
  chosen,
  block,
  area,
  actions,
  pageActions,
  publicPath,
  isPublic,
  onSite,
  onLanguages,
  onStyle,
  styling,
  onHistory,
  onInbox,
  unread,
  children,
}: SectionsProps) {
  const { isMobile, setOpenMobile } = useSidebar();
  /** On mobile this panel covers whatever opens, and the undo button. */
  const leaving =
    <Args extends unknown[]>(action: (...args: Args) => void) =>
    (...args: Args) => {
      setOpenMobile(false);
      action(...args);
    };
  const folding = useFolded("pages");
  const content = useRef<HTMLDivElement>(null);
  function remove(page: Page) {
    flushSync(() => leaving(pageActions.remove)(page));
    if (isMobile) return;
    // Its button disappeared: the focus stays in the lists, on the page left open.
    content.current?.querySelector<HTMLElement>("a[aria-current]")?.focus();
  }
  const local: PageActions = {
    ...pageActions,
    add: leaving(pageActions.add),
    addEntry: leaving(pageActions.addEntry),
    settings: leaving(pageActions.settings),
    browse: leaving(pageActions.browse),
    remove,
  };
  const listed = { document, manifest, page, actions: local };
  return (
    <Sidebar
      role="navigation"
      aria-label="Pages and sections"
      className="top-(--header-height) h-[calc(100dvh-var(--header-height))]!"
    >
      <SidebarContent ref={content}>
        <SidebarGroup>
          <GroupHeader {...folding} icon={File} title="Pages" add="Add page" onAdd={() => local.add()} />
          <SidebarGroupContent hidden={folding.folded}>
            <SidebarMenu aria-label="Pages">
              {document.pages
                .filter(({ collection }) => !collection)
                .map((item) => (
                  <PageItem key={item.id} {...listed} item={item} />
                ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
        {manifest.collections?.map((collection) => (
          <EntryGroup key={collection.name} {...listed} collection={collection} />
        ))}
        {page && actions && (
          <>
            <SidebarSeparator className="w-auto!" />
            <SidebarGroup>
              <GroupHeader
                icon={Layers}
                title="Sections"
                add="Add section"
                onAdd={() => leaving(actions.add)(page.blocks.length)}
              />
              <SidebarGroupContent>
                <AreaItem page={page} area="header" active={area === "header"} />
                {/* On mobile only what was chosen is marked: the first one is not in sight. */}
                <SectionList manifest={manifest} page={page} active={isMobile ? chosen : block} actions={actions} />
                <AreaItem page={page} area="footer" active={area === "footer"} />
              </SidebarGroupContent>
            </SidebarGroup>
          </>
        )}
      </SidebarContent>
      <SidebarFooter className="border-t text-sm">
        {page && isPublic === false && (
          <p className="px-2 py-1 text-muted-foreground">This page is not published yet.</p>
        )}
        {/* In rows: the sections above need the room. */}
        <div className="flex gap-1 empty:hidden">
          {onInbox && (
            <SidebarMenuButton className="h-8 flex-1" onClick={() => leaving(onInbox)()}>
              <Inbox /> <span>Messages</span>
              {unread > 0 && (
                <Badge className="ml-auto">
                  {unread}
                  <span className="sr-only">unread</span>
                </Badge>
              )}
            </SidebarMenuButton>
          )}
          {page && isPublic !== false && (
            <SidebarMenuButton asChild className="h-8 flex-1">
              <a
                href={publicPath ?? page.path}
                target="_blank"
                rel="noreferrer"
                title="View the public site"
                aria-label="View the public site"
              >
                <ExternalLink /> <span>Public site</span>
              </a>
            </SidebarMenuButton>
          )}
        </div>
        <div role="group" aria-label="The whole site" className="flex">
          {onStyle && (
            <SiteTool icon={Palette} name={STYLE_TITLE} aria-pressed={styling} onClick={leaving(onStyle)}>
              Style
            </SiteTool>
          )}
          <SiteTool icon={PanelsTopLeft} name="Name, menu and footer" onClick={leaving(onSite)}>
            Menu
          </SiteTool>
          <SiteTool icon={Languages} name="Languages" onClick={leaving(onLanguages)}>
            Languages
          </SiteTool>
          <SiteTool icon={History} name="Version history" onClick={leaving(onHistory)}>
            History
          </SiteTool>
        </div>
        <div className="flex items-center justify-between gap-1 pl-2">{children}</div>
      </SidebarFooter>
    </Sidebar>
  );
}

interface SiteToolProps {
  icon: LucideIcon;
  /** All of it; below the icon there is only room for a word. */
  name: string;
  "aria-pressed"?: boolean;
  onClick: () => void;
  children: string;
}

/** Something that belongs to the whole site. */
const SiteTool = ({ icon: Icon, name, onClick, children, ...pressed }: SiteToolProps) => (
  <Button
    variant="ghost"
    aria-label={name}
    title={name}
    className="h-12 min-w-0 flex-auto flex-col gap-1 px-1! text-xs font-normal aria-pressed:bg-selected aria-pressed:shadow-selected"
    onClick={() => onClick()}
    {...pressed}
  >
    <Icon /> {children}
  </Button>
);

/** Above and below the sections, as on the page. */
function AreaItem({ page, area, active }: { page: Page; area: Area; active: boolean }) {
  const Icon = AREA_ICONS[area];
  return (
    <SidebarMenu aria-label={`${AREA_NAMES[area]} of the site`}>
      <SidebarMenuItem>
        <NavLink path={pathTo(page.id, area)} active={active} className={cn("gap-3 pl-8", CHOSEN)}>
          <Icon /> <span>{AREA_NAMES[area]}</span>
        </NavLink>
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

interface SectionListProps {
  manifest: Manifest;
  page: Page;
  active?: Block;
  actions: SectionActions;
}

function SectionList({ manifest, page, active, actions }: SectionListProps) {
  const { isMobile, setOpenMobile } = useSidebar();
  const root = useRef<HTMLDivElement>(null);
  const sensors = useSensors(
    // With some slack, an imprecise tap does not drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const { blocks } = page;
  const position = (id: string | number) => blocks.findIndex((block) => block.id === id);
  const name = (id: string | number) => describeBlock(manifest, blocks[position(id)]!).label;

  const local: SectionActions = {
    ...actions,
    add(index) {
      setOpenMobile(false);
      actions.add(index);
    },
    duplicate(block) {
      setOpenMobile(false);
      actions.duplicate(block);
    },
    remove(block) {
      const index = blocks.indexOf(block);
      flushSync(() => actions.remove(block));
      // The panel covers the undo button.
      if (isMobile) return setOpenMobile(false);
      // Its button disappeared: the focus stays in the list, on whichever takes its place or, without any, on the button to add one.
      const group = root.current?.closest("[data-sidebar=group]");
      const links = root.current?.querySelectorAll<HTMLElement>("a");
      const next =
        links?.[Math.min(index, links.length - 1)] ?? group?.querySelector<HTMLElement>("[data-sidebar=group-action]");
      next?.focus();
    },
  };

  function onDragEnd({ active, over }: DragEndEvent) {
    if (over) actions.move(blocks[position(active.id)]!, position(over.id));
  }

  return (
    <div ref={root}>
      <DndContext
        id="sections"
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragEnd={onDragEnd}
        accessibility={{
          screenReaderInstructions: {
            draggable:
              "Press space to pick up the section, move it with the arrow keys and press space again to drop it. Escape cancels.",
          },
          announcements: {
            // When picked up it is already over its position, and that gets announced.
            onDragStart: () => undefined,
            onDragOver: ({ active, over }) =>
              over ? `${name(active.id)} over position ${position(over.id) + 1} of ${blocks.length}` : undefined,
            // The move is already announced, with buttons or dragging.
            onDragEnd: () => undefined,
            onDragCancel: ({ active }) => `${name(active.id)} stays in its place`,
          },
        }}
      >
        <SortableContext items={blocks} strategy={verticalListSortingStrategy}>
          <SidebarMenu aria-label="Sections">
            {blocks.map((block) => (
              <SectionItem
                key={block.id}
                manifest={manifest}
                page={page}
                block={block}
                active={block === active}
                actions={local}
              />
            ))}
          </SidebarMenu>
        </SortableContext>
      </DndContext>
      {blocks.length === 0 && <p className="px-2 py-1 text-sm text-muted-foreground">This page has no sections yet.</p>}
    </div>
  );
}

interface SectionItemProps extends Omit<SectionListProps, "active"> {
  block: Block;
  active: boolean;
}

function SectionItem({ manifest, page, block, active, actions }: SectionItemProps) {
  /** The data of an entry always goes first. */
  const fixed = page.blocks.indexOf(block) < fixedSections(manifest, page);
  const sortable = useSortable({ id: block.id, disabled: fixed, attributes: { roleDescription: "draggable" } });
  const { transform, transition, isDragging } = sortable;
  const { label, summary } = describeBlock(manifest, block);
  // There may be several of the same type.
  const name = summary ? `${label}, ${summary}` : label;
  const repeated = page.blocks.some((other) => other !== block && other.type === block.type);
  const Icon = iconOf(manifest, block);
  return (
    <SidebarMenuItem
      ref={sortable.setNodeRef}
      // It only moves vertically.
      style={{ transform: transform ? `translateY(${transform.y}px)` : undefined, transition }}
      className={cn(isDragging && "z-10 rounded-md bg-card shadow-lg")}
    >
      <NavLink path={pathTo(page.id, block.id)} active={active} title={summary} className={cn("gap-3 pl-8", CHOSEN)}>
        <Icon />
        <span className={cn("grid min-w-0", !block.visible && "text-muted-foreground")}>
          <span className="truncate">{label}</span>
          <span className={cn(repeated ? "truncate text-xs text-muted-foreground" : "sr-only")}>{summary}</span>
        </span>
        {!block.visible && <EyeOff aria-label="Hidden" className="ml-auto" />}
      </NavLink>
      {!fixed && (
        <>
          <button
            ref={sortable.setActivatorNodeRef}
            type="button"
            {...sortable.attributes}
            {...sortable.listeners}
            aria-label={`Move ${name}`}
            className="absolute inset-y-0 left-0 flex w-8 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground outline-hidden transition-colors group-hover/menu-item:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring active:cursor-grabbing"
          >
            <GripVertical className="size-4" />
          </button>
          <SectionMenu manifest={manifest} page={page} block={block} actions={actions} ordering>
            <SidebarMenuAction aria-label={`Actions for ${name}`} className={ACTION}>
              <Ellipsis />
            </SidebarMenuAction>
          </SectionMenu>
        </>
      )}
    </SidebarMenuItem>
  );
}

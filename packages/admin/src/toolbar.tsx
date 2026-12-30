import type { Editor } from "@inkrivet/editor";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@inkrivet/ui/components/breadcrumb";
import { SidebarTrigger } from "@inkrivet/ui/components/sidebar";
import { ToggleGroup, ToggleGroupItem } from "@inkrivet/ui/components/toggle-group";
import { cn } from "cn";
import { ArrowLeft, Eye, EyeOff, Monitor, Redo2, Smartphone, Tablet, Undo2 } from "lucide-react";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import { IconButton } from "./icon-button.tsx";
import logo from "./logo.svg?url";
import { SaveStatus } from "./save-status.tsx";
import type { Device } from "./use-board.ts";
import type { Undo } from "./use-undo.ts";

const DEVICE =
  "w-10 text-muted-foreground hover:bg-accent hover:text-foreground data-[state=on]:bg-selected data-[state=on]:text-foreground data-[state=on]:shadow-selected";

interface ToolbarProps {
  editor: Editor;
  undo: Undo;
  site: string;
  /** The open page. */
  name: string;
  /** Whether there is something visitors do not see yet; `undefined` if unknown. */
  unpublished?: boolean;
  /** Whether a section was chosen, to go back from it on mobile. */
  onBack?: () => void;
  device: Device;
  onDevice: (device: Device) => void;
  viewing: boolean;
  onViewing: (viewing: boolean) => void;
  /** To choose which one is being written. */
  languages: ReactNode;
  /** The last thing on the bar: publishing. */
  children: ReactNode;
}

/** Top bar: where you are, how it looks and what can be undone. */
export function Toolbar({
  editor,
  undo,
  site,
  name,
  unpublished,
  onBack,
  device,
  onDevice,
  viewing,
  onViewing,
  languages,
  children,
}: ToolbarProps) {
  const canUndo = useStore(editor.store, (state) => state.undo.length > 0);
  const canRedo = useStore(editor.store, (state) => state.redo.length > 0);
  return (
    <header className="flex h-(--header-height) shrink-0 items-center gap-0.5 border-b bg-card px-2 md:gap-1 md:px-3">
      {!viewing && onBack && (
        <IconButton label="Back to the page" className="md:hidden" onClick={onBack}>
          <ArrowLeft />
        </IconButton>
      )}
      {!viewing && <SidebarTrigger className={cn("size-9", onBack && "max-md:hidden")} />}
      <img src={logo} alt="InkRivet" className="mx-1 h-7 max-md:hidden" />
      <Breadcrumb aria-label="Location" className="min-w-0 max-md:hidden">
        <BreadcrumbList className="flex-nowrap">
          <BreadcrumbItem className="truncate">{site}</BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem className="truncate">
            <BreadcrumbPage>{name}</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>
      <div className="ml-auto" />
      <SaveStatus editor={editor} unpublished={unpublished} />
      {languages}
      <ToggleGroup
        type="single"
        size="sm"
        spacing={1}
        aria-label="Preview size"
        value={device}
        onValueChange={(next) => next && onDevice(next as Device)}
        className="mx-1 max-md:hidden"
      >
        <ToggleGroupItem value="desktop" aria-label="Desktop" title="Desktop" className={DEVICE}>
          <Monitor />
        </ToggleGroupItem>
        <ToggleGroupItem value="tablet" aria-label="Tablet" title="Tablet" className={DEVICE}>
          <Tablet />
        </ToggleGroupItem>
        <ToggleGroupItem value="phone" aria-label="Phone" title="Phone" className={DEVICE}>
          <Smartphone />
        </ToggleGroupItem>
      </ToggleGroup>
      <IconButton label="Undo" disabled={!canUndo} onClick={undo.undo}>
        <Undo2 />
      </IconButton>
      <IconButton label="Redo" disabled={!canRedo} onClick={undo.redo}>
        <Redo2 />
      </IconButton>
      <IconButton
        label="Preview"
        aria-pressed={viewing}
        className="aria-pressed:bg-selected aria-pressed:shadow-selected"
        onClick={() => onViewing(!viewing)}
      >
        {viewing ? <EyeOff /> : <Eye />}
      </IconButton>
      {children}
    </header>
  );
}

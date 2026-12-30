import { Button } from "@inkrivet/ui/components/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@inkrivet/ui/components/dropdown-menu";
import { cn } from "cn";
import { Ellipsis, ExternalLink, ImagePlus, Images, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { IconButton } from "./icon-button.tsx";
import { ImagePicker } from "./image-picker.tsx";
import { useAssets } from "./images.tsx";
import type { ControlProps } from "./labeled-field.tsx";

interface ImageFieldProps {
  control: ControlProps;
  label: string;
  /** Empty if none is chosen. */
  id: string;
  onChange: (id: string) => void;
  onExpired: () => void;
}

interface AddImagesProps {
  /** How many more fit. */
  room: number;
  onAdd: (ids: string[]) => void;
  onExpired: () => void;
}

/** Several images at once, for a list that has one in each item. */
export function AddImages({ room, onAdd, onExpired }: AddImagesProps) {
  const [picking, setPicking] = useState(false);
  return (
    <ImagePicker open={picking} onOpenChange={setPicking} room={room} onPick={onAdd} onExpired={onExpired}>
      <Button variant="outline" disabled={room < 1}>
        <Images /> Add images
      </Button>
    </ImagePicker>
  );
}

/** The chosen image, as wide as the panel. Pressing it changes it; the rest is in its menu. */
export function ImageField({ control, label, id, onChange, onExpired }: ImageFieldProps) {
  const current = useAssets(id ? [id] : []).get(id);
  const [picking, setPicking] = useState(false);
  const image = useRef<HTMLButtonElement>(null);
  return (
    <div className="relative">
      <ImagePicker
        open={picking}
        onOpenChange={setPicking}
        value={id}
        onPick={([id]) => id && onChange(id)}
        onExpired={onExpired}
      >
        {/* The same button with and without an image: it keeps the focus. */}
        <Button
          ref={image}
          {...control}
          variant="outline"
          aria-label={`${id ? "Change" : "Choose"}: ${label}`}
          className={cn(
            "aspect-video h-auto w-full overflow-hidden p-0 text-muted-foreground",
            id ? "border-border bg-muted" : "border-dashed",
          )}
        >
          {current && (
            <img
              src={current.thumbnailUrl}
              alt=""
              className="size-full object-cover transition-opacity hover:opacity-90"
            />
          )}
          {/* With one chosen, it just has not arrived yet. */}
          {!id && (
            <>
              <ImagePlus /> Choose
            </>
          )}
        </Button>
      </ImagePicker>
      {id && (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <IconButton
              label={`Actions for ${label}`}
              variant="outline"
              size="icon-sm"
              className="absolute top-2 right-2 border-transparent bg-card"
            >
              <Ellipsis />
            </IconButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            onCloseAutoFocus={(event) => {
              // The action may have taken the focus elsewhere.
              if (document.activeElement !== document.body) event.preventDefault();
            }}
          >
            <DropdownMenuItem onSelect={() => setPicking(true)}>
              <Images /> Change
            </DropdownMenuItem>
            <DropdownMenuItem asChild disabled={!current}>
              <a href={current?.url} target="_blank" rel="noreferrer">
                <ExternalLink /> View full size
              </a>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                onChange("");
                // This menu goes away with the image.
                image.current?.focus();
              }}
            >
              <Trash2 /> Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </div>
  );
}

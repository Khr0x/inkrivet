import type { Asset } from "@inkrivet/client/studio";
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api.ts";
import { type FieldDefinition, type KnownAssets, mediaIds, showValue } from "./describe.ts";

interface Images {
  /** The ones already seen, by ID. It is not the whole library. */
  known: KnownAssets;
  remember: (assets: Asset[]) => void;
  /** Fetches one that the content uses and is not known yet. */
  find: (id: string) => Promise<void>;
}

const ImagesContext = createContext<Images | undefined>(undefined);

/** The known images, common to the whole panel. */
export function ImagesProvider({ children }: { children: ReactNode }) {
  const [known, setKnown] = useState<KnownAssets>(new Map());
  const searching = useRef(new Set<string>());
  const remember = useCallback(
    (assets: Asset[]) => setKnown((all) => new Map([...all, ...assets.map((asset) => [asset.id, asset] as const)])),
    [],
  );
  const find = useCallback(
    async (id: string) => {
      // The same image may be visible in several places at once.
      if (searching.current.has(id)) return;
      searching.current.add(id);
      try {
        remember([await api.asset(id)]);
      } catch {
        // Work can go on without seeing it; it is tried again the next time it is shown.
      } finally {
        searching.current.delete(id);
      }
    },
    [remember],
  );
  const images = useMemo(() => ({ known, remember, find }), [known, remember, find]);
  return <ImagesContext value={images}>{children}</ImagesContext>;
}

export const useImages = () => useContext(ImagesContext)!;

/** The known images; any of `ids` that are missing arrive later. */
export function useAssets(ids: string[]): KnownAssets {
  const { known, find } = useImages();
  const missing = ids.filter((id) => !known.has(id)).join(" ");
  useEffect(() => {
    for (const id of missing.split(" ").filter(Boolean)) void find(id);
  }, [missing, find]);
  return known;
}

/** Readable value of a field. Images are shown: a photo is not recognized by its name. */
export function Value({ value, definition }: { value: unknown; definition?: FieldDefinition }) {
  const known = useAssets(mediaIds(value, definition));
  const asset = definition?.rule.kind === "media" ? known.get(String(value)) : undefined;
  if (!asset) return showValue(value, definition, known);
  return (
    <span className="inline-flex items-center gap-2 align-middle">
      <img src={asset.thumbnailUrl} alt="" className="h-10 w-15 shrink-0 rounded-sm border object-cover" />
      {asset.name}
    </span>
  );
}

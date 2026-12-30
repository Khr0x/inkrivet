import type { Manifest, SavedSection } from "@inkrivet/client/studio";
import { Button } from "@inkrivet/ui/components/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@inkrivet/ui/components/dialog";
import { Input } from "@inkrivet/ui/components/input";
import { Spinner } from "@inkrivet/ui/components/spinner";
import { useState } from "react";
import { api } from "./api.ts";
import { type Block, describeBlock } from "./describe.ts";
import { ErrorText } from "./failure.tsx";
import { LabeledField } from "./labeled-field.tsx";
import { useRequest } from "./use-request.ts";

/** The same limit as on the server. */
export const MAX_NAME = 80;

interface FormProps {
  manifest: Manifest;
  block: Block;
  onSaved: (section: SavedSection) => void;
  onExpired: () => void;
}

interface SaveSectionProps extends Omit<FormProps, "block"> {
  /** The one to keep, with the dialog open. */
  block?: Block;
  onClose: () => void;
  /** Already closed: time to set the focus. */
  onClosed: () => void;
}

/** Keeps a copy of a section, under a name, to add it to other pages. */
export function SaveSection({ block, onClose, onClosed, ...props }: SaveSectionProps) {
  return (
    <Dialog open={!!block} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className="sm:max-w-md"
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader className="text-left">
          <DialogTitle>Save section</DialogTitle>
          <DialogDescription>
            You will find it in “Add section”, on every page. Each time a copy is added: changing one does not change
            the others.
          </DialogDescription>
        </DialogHeader>
        {block && <SaveForm block={block} {...props} />}
      </DialogContent>
    </Dialog>
  );
}

function SaveForm({ manifest, block, onSaved, onExpired }: FormProps) {
  const { label, summary } = describeBlock(manifest, block);
  const [name, setName] = useState((summary || label).slice(0, MAX_NAME));
  const { busy, problem, setProblem, run } = useRequest(onExpired);
  const save = () =>
    run(
      async () => onSaved(await api.saveSection(name, block)),
      (code) => {
        if (code !== "validation_failed") return false;
        setProblem("This section has something to fix first. Look for the fields marked in red.");
        return true;
      },
    );
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && name.trim()) void save();
      }}
    >
      <LabeledField label="Name">
        {(control) => (
          <Input
            {...control}
            required
            maxLength={MAX_NAME}
            value={name}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setName(event.currentTarget.value)}
          />
        )}
      </LabeledField>
      <ErrorText>{problem}</ErrorText>
      <DialogFooter>
        <Button type="submit" disabled={busy || !name.trim()}>
          {busy && <Spinner />}
          Save
        </Button>
      </DialogFooter>
    </form>
  );
}

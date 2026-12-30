import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@inkrivet/ui/components/dialog";
import { cn } from "cn";
import type { ReactNode } from "react";

interface FullDialogProps {
  title: string;
  description: string;
  open: boolean;
  onClose: () => void;
  /** Already closed: time to set the focus. */
  onClosed: () => void;
  /** Its size on desktop. */
  className: string;
  children: ReactNode;
}

/** A tall dialog, with its own scrolling. On mobile it takes the whole screen. */
export function FullDialog({ title, description, open, onClose, onClosed, className, children }: FullDialogProps) {
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        className={cn(
          "flex flex-col gap-0 overflow-hidden p-0 max-md:h-dvh max-md:max-w-none max-md:rounded-none max-md:border-0",
          className,
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          onClosed();
        }}
      >
        <DialogHeader className="gap-1 border-b bg-card p-4 pr-12 text-left">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

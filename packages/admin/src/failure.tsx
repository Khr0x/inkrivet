import { Button } from "@inkrivet/ui/components/button";
import { cn } from "cn";

/** A problem, announced when it appears. Without text it takes up no space. */
export function ErrorText({ children, className }: { children?: string; className?: string }) {
  if (!children) return null;
  return (
    <p role="alert" className={cn("text-sm text-destructive", className)}>
      {children}
    </p>
  );
}

/** Something could not be loaded, and it can be tried again. */
export function Failure({ problem, onRetry }: { problem: string; onRetry: () => void }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 p-3 text-sm">
      <ErrorText>{problem}</ErrorText>
      <Button variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

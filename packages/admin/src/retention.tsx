import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@inkrivet/ui/components/alert-dialog";
import { Button } from "@inkrivet/ui/components/button";
import { Label } from "@inkrivet/ui/components/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@inkrivet/ui/components/select";
import { Spinner } from "@inkrivet/ui/components/spinner";
import { useRef, useState } from "react";
import { api } from "./api.ts";
import { ErrorText } from "./failure.tsx";
import { useRequest } from "./use-request.ts";

const FOREVER = "forever";
const PERIODS: Record<number, string> = {
  30: "30 days",
  90: "3 months",
  180: "6 months",
  365: "1 year",
  730: "2 years",
};
const nameOf = (days: number) => PERIODS[days] ?? `${days} days`;

interface RetentionProps {
  /** `null` if they are kept until someone deletes them. */
  days: number | null;
  /** Only the owner account changes the period. */
  allowed: boolean;
  onChanged: (days: number | null, deleted: number) => void;
  onExpired: () => void;
}

/** How long messages are kept. Before deleting any, it says how many they will be. */
export function Retention({ days, allowed, onChanged, onExpired }: RetentionProps) {
  /** The chosen period that would delete messages, waiting for confirmation. */
  const [pending, setPending] = useState<{ days: number; count: number }>();
  const { busy, problem, setProblem, run } = useRequest(onExpired);
  const trigger = useRef<HTMLButtonElement>(null);
  // While closing it is still drawn for a moment.
  const last = useRef(pending);
  if (pending) last.current = pending;
  const asked = last.current;

  async function save(next: number | null) {
    const deleted = await api.setRetention(next);
    setPending(undefined);
    onChanged(next, deleted);
  }
  const choose = (value: string) =>
    run(async () => {
      const next = value === FOREVER ? null : Number(value);
      const count = next ? await api.previewRetention(next) : 0;
      if (next && count) setPending({ days: next, count });
      else await save(next);
    });

  if (!allowed) {
    return (
      <p className="border-t bg-card px-4 py-3 text-sm text-muted-foreground">
        {days
          ? `Messages are deleted automatically after ${nameOf(days)}.`
          : "Messages are kept until someone deletes them."}
      </p>
    );
  }
  const options = [...new Set([...Object.keys(PERIODS).map(Number), ...(days ? [days] : [])])].sort((a, b) => a - b);
  return (
    <div className="grid gap-2 border-t bg-card px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Label htmlFor="retention">Keep messages</Label>
        <Select value={String(days ?? FOREVER)} onValueChange={(value) => !busy && choose(value)}>
          <SelectTrigger ref={trigger} id="retention" aria-describedby="retention-help" className="min-w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={FOREVER}>Forever</SelectItem>
            {options.map((option) => (
              <SelectItem key={option} value={String(option)}>
                {nameOf(option)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {busy && !pending && <Spinner aria-label="Saving the period" />}
      </div>
      <p id="retention-help" className="text-xs text-muted-foreground">
        {days
          ? "After that time they are deleted automatically, read or not."
          : "They are only deleted if someone does it."}
      </p>
      {!pending && <ErrorText>{problem}</ErrorText>}
      <AlertDialog
        open={!!pending}
        onOpenChange={(open) => {
          if (open || busy) return;
          setProblem("");
          setPending(undefined);
        }}
      >
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            trigger.current?.focus();
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>
              {asked?.count === 1 ? "Delete 1 message now?" : `Delete ${asked?.count} messages now?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {asked?.count === 1 ? "It is" : "They are"} older than {nameOf(asked?.days ?? 0)}.{" "}
              {asked?.count === 1 ? "It" : "They"} will be deleted forever, and the rest once they reach that age. This
              cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ErrorText>{problem}</ErrorText>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={busy} onClick={() => run(() => save(pending!.days))}>
              {busy && <Spinner />}
              Delete and save
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

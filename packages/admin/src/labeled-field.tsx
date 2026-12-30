import { Field, FieldDescription, FieldError, FieldLabel } from "@inkrivet/ui/components/field";
import { type ReactNode, useId } from "react";

export interface ControlProps {
  id: string;
  "aria-invalid"?: true;
  "aria-describedby"?: string;
}

interface LabeledFieldProps {
  label: string;
  /** Path of the field in the block, to take the focus to it. */
  path?: string;
  hint?: ReactNode;
  /** Prevents saving or publishing it as it is. */
  error?: string;
  /** It only needs to be filled in. */
  notice?: string;
  children: (props: ControlProps) => ReactNode;
}

/** shadcn's `Field`, with its messages tied to the control for screen readers. */
export function LabeledField({ label, path, hint, error, notice, children }: LabeledFieldProps) {
  const id = useId();
  const described = [(error ?? notice) && `${id}-message`, hint && `${id}-hint`].filter(Boolean).join(" ");
  return (
    <Field data-field={path} data-invalid={!!error} className="gap-1.5">
      <FieldLabel htmlFor={id} className="text-foreground">
        {label}
      </FieldLabel>
      {children({
        id,
        ...(error && { "aria-invalid": true as const }),
        ...(described && { "aria-describedby": described }),
      })}
      {error && <FieldError id={`${id}-message`}>{error}</FieldError>}
      {!error && notice && <FieldDescription id={`${id}-message`}>{notice}</FieldDescription>}
      {hint && <FieldDescription id={`${id}-hint`}>{hint}</FieldDescription>}
    </Field>
  );
}

/** There is something the server rejected inside. */
export const Wrong = () => (
  <span className="size-1.5 shrink-0 rounded-full bg-destructive">
    <span className="sr-only">(something to fix)</span>
  </span>
);

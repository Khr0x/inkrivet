import { type FormEvent, useState } from "react";

/** On submit it points at what is missing and goes to it; afterwards it is fixed along the way. */
export function useChecked<Name extends string>(wrong: Record<Name, boolean>, action: () => void) {
  const [tried, setTried] = useState(false);
  const failed = Object.fromEntries(Object.entries(wrong).map(([name, is]) => [name, tried && is])) as Record<
    Name,
    boolean
  >;
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!Object.values(wrong).some(Boolean)) return action();
    setTried(true);
    const form = event.currentTarget;
    requestAnimationFrame(() => form.querySelector<HTMLElement>("[aria-invalid=true]")?.focus());
  }
  return { failed, tried, onSubmit };
}

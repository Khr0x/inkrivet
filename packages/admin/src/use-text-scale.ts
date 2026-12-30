import { useLayoutEffect, useState } from "react";
import { type Look, type Scale, lookKey, scalesOf, selectorOf } from "./look.ts";

/** The style that decides how big a text is, among those of what it belongs to. `tag`: its element. */
export function useTextScale(view: Document, field: string, tag: string, look?: Look): Scale | undefined {
  const [scale, setScale] = useState<Scale>();
  const selector = look && selectorOf(look.owner);
  const key = look && lookKey(look);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `selector` and `key` say what `look` has
  useLayoutEffect(() => {
    const window = view.defaultView;
    // It is being loaded again, and the next one is on its way.
    if (!window) return;
    if (!look || !selector) return setScale(undefined);
    const update = () => {
      const owner = view.querySelector(selector);
      const element = owner?.querySelector(`[data-cms-field="${CSS.escape(field)}"]`);
      if (!owner || !element) return setScale(undefined);
      const computed = window.getComputedStyle(element);
      setScale(scalesOf(owner, look.fields, look.values, element, () => [Number.parseFloat(computed.fontSize)])[0]);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [view, selector, field, tag, key]);
  return scale;
}

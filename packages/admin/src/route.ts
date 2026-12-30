import { useSyncExternalStore } from "react";

const subscribe = (notify: () => void) => {
  addEventListener("popstate", notify);
  return () => removeEventListener("popstate", notify);
};

/** Parts of the path after `/admin`: page and section. */
export const useRoute = () =>
  useSyncExternalStore(subscribe, () => location.pathname)
    .split("/")
    .filter(Boolean)
    .slice(1);

export const pathTo = (...parts: string[]) => ["/admin", ...parts].join("/");

export function navigate(path: string, { replace = false } = {}) {
  if (path === location.pathname + location.hash) return;
  history[replace ? "replaceState" : "pushState"](null, "", path);
  dispatchEvent(new PopStateEvent("popstate"));
}

import { useSyncExternalStore } from "react";

const watchers = new Set<() => void>();

export function go(path: string, replace = false) {
  // Remembers whether there is a page of ours to go back to.
  const inside = replace ? (history.state?.inside ?? false) : true;
  history[replace ? "replaceState" : "pushState"]({ inside }, "", path);
  watchers.forEach((watcher) => watcher());
}

export function usePath() {
  return useSyncExternalStore(
    (watcher) => {
      watchers.add(watcher);
      window.addEventListener("popstate", watcher);
      return () => {
        watchers.delete(watcher);
        window.removeEventListener("popstate", watcher);
      };
    },
    () => location.pathname,
  );
}

/** One step back, or to a given page if this one was opened directly. */
export function back(otherwise: string) {
  if (history.state?.inside) history.back();
  else go(otherwise, true);
}

import { useSyncExternalStore } from "react";

const watchers = new Set<() => void>();

export function go(path: string, replace = false) {
  history[replace ? "replaceState" : "pushState"](null, "", path);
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

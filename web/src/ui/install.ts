import { useSyncExternalStore } from "react";

type Invitation = Event & { prompt: () => Promise<{ outcome: string }> };
let invitation: Invitation | null = null;
const watchers = new Set<() => void>();
const show = (next: Invitation | null) => { invitation = next; watchers.forEach((watcher) => watcher()); };

/** Lets phones and computers add Teevra like an app. The browser says when that is possible. */
export function prepareInstall() {
  addEventListener("beforeinstallprompt", (event) => { event.preventDefault(); show(event as Invitation); });
  addEventListener("appinstalled", () => show(null));
  if (import.meta.env.PROD && "serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
}

export function useInstall() {
  const current = useSyncExternalStore((watcher) => { watchers.add(watcher); return () => watchers.delete(watcher); }, () => invitation);
  return current && (async () => { await current.prompt(); show(null); });
}

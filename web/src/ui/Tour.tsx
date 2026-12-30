import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

export type Stop = { target: string; title: string; text: string };

const key = (name: string, account: string) => `teevra.tour.${name}.${account}`;

/** Remembers per person and browser. Without storage, the tour simply isn't shown by itself. */
function seen(name: string, account: string) {
  try {
    return localStorage.getItem(key(name, account)) !== null;
  } catch {
    return true;
  }
}

function remember(name: string, account: string) {
  try {
    localStorage.setItem(key(name, account), "seen");
  } catch {
    // It will be offered again, which does no harm.
  }
}

/** Starts by itself the first time, and again whenever `start` is called. */
export function useTour(name: string, account: string, ready: boolean) {
  const [running, setRunning] = useState(false);
  useEffect(() => {
    if (ready && !seen(name, account)) setRunning(true);
  }, [name, account, ready]);
  const end = useCallback(() => {
    remember(name, account);
    setRunning(false);
  }, [name, account]);
  return { running, start: useCallback(() => setRunning(true), []), end };
}

const visible = (stop: Stop) => {
  const box = document.querySelector(stop.target)?.getBoundingClientRect();
  return !!box && box.width > 0;
};

/** Points at one part of the page after another and says what it is for. */
export function Tour({ stops, onEnd }: { stops: Stop[]; onEnd: () => void }) {
  // Some parts are missing for readers or on small screens. Those stops are left out.
  const [route] = useState(() => stops.filter(visible));
  const [at, setAt] = useState(0);
  const [box, setBox] = useState<DOMRect | null>(null);
  const next = useRef<HTMLButtonElement>(null);
  const stop = route[at];

  useLayoutEffect(() => {
    if (!stop) return;
    const target = document.querySelector(stop.target);
    target?.scrollIntoView({ block: "nearest" });
    const measure = () => setBox(document.querySelector(stop.target)?.getBoundingClientRect() ?? null);
    measure();
    // The page may still be settling, for example while fonts arrive.
    const timer = setInterval(measure, 250);
    addEventListener("resize", measure);
    return () => {
      clearInterval(timer);
      removeEventListener("resize", measure);
    };
  }, [stop]);

  const shown = box !== null;
  useEffect(() => {
    if (shown) next.current?.focus();
  }, [at, shown]);

  useEffect(() => {
    if (!route.length) onEnd();
    const press = (event: KeyboardEvent) => {
      if (event.key === "Escape") onEnd();
      if (event.key === "ArrowRight") setAt((current) => Math.min(route.length - 1, current + 1));
      if (event.key === "ArrowLeft") setAt((current) => Math.max(0, current - 1));
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [route, onEnd]);

  if (!stop || !box) return null;
  const width = Math.min(340, innerWidth - 24);
  const left = Math.max(12, Math.min(innerWidth - width - 12, box.left + box.width / 2 - width / 2));
  // Below the target if there is room, above it if not, and inside it if it fills the page.
  const room = 230;
  const place = box.bottom + room < innerHeight ? { top: box.bottom + 16 } : box.top > room ? { bottom: innerHeight - box.top + 16 } : { top: Math.max(box.top, 0) + 90 };
  return (
    <div className="tour">
      <div className="spot" style={{ left: box.left - 6, top: box.top - 6, width: box.width + 12, height: box.height + 12 }} />
      <div className="stop" role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-text" style={{ width, left, ...place }}>
        <h2 id="tour-title">{stop.title}</h2>
        <p id="tour-text">{stop.text}</p>
        <div className="actions">
          <button ref={next} className="button small" onClick={() => (at + 1 < route.length ? setAt(at + 1) : onEnd())}>{at + 1 < route.length ? "Next" : "Start"}</button>
          {at > 0 && <button className="button small quiet" onClick={() => setAt(at - 1)}>Back</button>}
          <span className="soft">{at + 1} of {route.length}</span>
          {at + 1 < route.length && <button className="plain" onClick={onEnd}>Skip the tour</button>}
        </div>
      </div>
    </div>
  );
}

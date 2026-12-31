import { useCallback, useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import type { Me } from "../api";
import type { CityScene } from "../city/scene";
import { useLive } from "../live";
import { Link } from "./kit";

export const Icon = ({ path }: { path: string }) => <svg className="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d={path} /></svg>;
export const ICON = {
  ride: "M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z", trips: "M5 4h14v17l-3-2-2 2-2-2-2 2-2-2-3 2zM9 9h6M9 13h6",
  drive: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM3.5 10.5l6.2 1M20.5 10.5l-6.2 1M12 14.5V21", city: "M3 21h18M5 21V9l5-3v15M10 21V4l9 4v13M14 11h1M14 15h1",
  guide: "M4 5q4-2 8 1 4-3 8-1v14q-4-2-8 1-4-3-8-1zM12 6v14", you: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21q0-7 8-7t8 7", follow: "M12 3v4M12 17v4M3 12h4M17 12h4M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  rain: "M7 15a4 4 0 0 1 0-8 5.5 5.5 0 0 1 10.5 1.5A3.3 3.3 0 0 1 17 15zM8 18l-1 3M12 18l-1 3M16 18l-1 3", rush: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2",
  back: "M15 5l-7 7 7 7", search: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5", clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3.5 2", map: "M9 4 3 6.5V20l6-2.5 6 2.5 6-2.5V4l-6 2.5zM9 4v13.5M15 6.5V20", go: "M9 5l7 7-7 7", swap: "M7 4v15M3.5 15.5 7 19l3.5-3.5M17 20V5M13.5 8.5 17 5l3.5 3.5", earn: "M4 7h16v12H4zM4 11h16M8 15h3",
  close: "M4 8h16v5H4zM6 13v7M18 13v7M6 8V5M18 8V5M8 13l4-5M14 13l4-5",
};

const TABS: Record<Me["role"], { href: string; name: string; icon: keyof typeof ICON }[]> = {
  RIDER: [{ href: "/ride", name: "Ride", icon: "ride" }, { href: "/trips", name: "Trips", icon: "trips" }],
  DRIVER: [{ href: "/drive", name: "Drive", icon: "drive" }, { href: "/earnings", name: "Earnings", icon: "earn" }],
  CONTROLLER: [{ href: "/control", name: "City", icon: "city" }],
};

/** At the bottom of a phone, where the thumb is, and at the left of a larger screen. */
export function Tabs({ me, path }: { me: Me; path: string }) {
  const { online } = useLive();
  const tabs = [...TABS[me.role], { href: "/account", name: "You", icon: "you" as const }, { href: "/handbook", name: "Guide", icon: "guide" as const }];
  return (
    <>
      <nav className="tabs" aria-label="Main">
        <Mark />
        {tabs.map((tab) => <Link key={tab.href} href={tab.href} aria-current={path === tab.href || path.startsWith(`${tab.href}/`) ? "page" : undefined}><Icon path={ICON[tab.icon]} /><span>{tab.name}</span></Link>)}
      </nav>
      {!online && <p className="lost" role="status">Reconnecting</p>}
    </>
  );
}

/** The letter T, moving fast. */
export const Mark = () => <svg className="mark" viewBox="0 0 48 48" aria-hidden="true"><path d="M17 8h27l-2.5 8H33l-7.5 24h-9L24 16h-9.5z" /><path className="wind" d="M4 20h13M2 27h12M7 34h6" /></svg>;

/** The name of a step, and the way back from it. */
export const StepHead = ({ title, onBack }: { title: string; onBack: () => void }) => <header className="step"><button type="button" aria-label="Back" onClick={onBack}><Icon path={ICON.back} /></button><h1>{title}</h1></header>;

type Snap = "low" | "middle" | "high";

/**
 * Holds what you can do. On a phone it can be pulled up and down anywhere; on a larger screen it stays at the side.
 * With `yields`, it also makes room by itself as soon as somebody touches the map, or while `aside` is set.
 */
export function Sheet({ scene, label, children, footer, full = false, yields = false, aside = false, more = "Show more", view }: { scene: CityScene; label: string; children: ReactNode; footer?: ReactNode; full?: boolean; yields?: boolean; aside?: boolean; more?: string; view: string }) {
  const sheet = useRef<HTMLElement>(null);
  const [snap, setSnap] = useState<Snap>("middle");
  const [pulled, setPulled] = useState<number | null>(null);
  const start = useRef({ y: 0, moved: false });
  // Something new should be seen, even if the sheet was pushed down before.
  useEffect(() => setSnap("middle"), [view]);
  useEffect(() => { if (aside) setSnap("low"); }, [aside]);
  useEffect(() => {
    if (!yields) return;
    const canvas = document.querySelector(".city canvas")!;
    // Only once the finger is lifted, so that the map doesn't shift under it.
    const lower = () => setSnap("low");
    const moved = () => addEventListener("pointerup", lower, { once: true });
    canvas.addEventListener("moved", moved);
    return () => { canvas.removeEventListener("moved", moved); removeEventListener("pointerup", lower); };
  }, [yields]);

  const measure = useCallback(() => {
    const box = sheet.current?.getBoundingClientRect();
    if (!box) return;
    if (innerWidth < 760) scene.setPadding(0, Math.min(innerHeight * 0.76, innerHeight - box.top));
    else scene.setPadding(box.right, 0);
  }, [scene]);
  useEffect(() => {
    const observer = new ResizeObserver(measure);
    observer.observe(sheet.current!);
    addEventListener("resize", measure);
    return () => { observer.disconnect(); removeEventListener("resize", measure); scene.setPadding(0, 0); };
  }, [scene, measure]);

  const next: Record<Snap, [Snap, Snap]> = { low: ["low", "middle"], middle: ["low", "high"], high: ["middle", "high"] };
  const letGo = (by: number) => { setPulled(null); if (by > 45) setSnap((now) => next[now][0]); else if (by < -30) setSnap((now) => next[now][1]); };

  // The whole sheet can be pulled, not only its handle. A finger still scrolls the content, unless there is nothing above it.
  const latest = useRef({ snap, letGo });
  latest.current = { snap, letGo };
  useEffect(() => {
    const box = sheet.current!;
    let from: { x: number; y: number } | null = null;
    let by: number | null = null;
    const down = (event: TouchEvent) => {
      by = null;
      const target = event.target as Element;
      const taken = event.touches.length > 1 || innerWidth >= 760 || box.classList.contains("full") || target.closest(".handle, .slide, input, .lane");
      from = taken ? null : { x: event.touches[0].clientX, y: event.touches[0].clientY };
    };
    const move = (event: TouchEvent) => {
      if (!from) return;
      const x = event.touches[0].clientX - from.x, y = event.touches[0].clientY - from.y;
      if (by === null) {
        if (Math.hypot(x, y) < 6) return;
        const content = box.querySelector(".content")!;
        const pulls = Math.abs(y) > Math.abs(x) && (latest.current.snap === "low" || (y > 0 && content.scrollTop <= 0));
        if (!pulls) { from = null; return; }
      }
      // Otherwise the browser would scroll, or reload the page.
      if (event.cancelable) event.preventDefault();
      by = y;
      setPulled(y);
    };
    const up = (event: TouchEvent) => {
      if (by !== null) { if (event.type === "touchend") latest.current.letGo(by); else setPulled(null); }
      from = by = null;
    };
    box.addEventListener("touchstart", down, { passive: true });
    box.addEventListener("touchmove", move, { passive: false });
    box.addEventListener("touchend", up);
    box.addEventListener("touchcancel", up);
    return () => { box.removeEventListener("touchstart", down); box.removeEventListener("touchmove", move); box.removeEventListener("touchend", up); box.removeEventListener("touchcancel", up); };
  }, []);

  return (
    <section ref={sheet} className={`sheet ${snap}${pulled !== null ? " held" : ""}${full ? " full" : ""}`} style={{ "--pulled": `${Math.max(0, pulled ?? 0)}px` } as React.CSSProperties} aria-label={label} onTransitionEnd={(event) => event.target === event.currentTarget && measure()}>
      <button
        type="button" className="handle" aria-label={snap === "low" ? "Show more" : "Show less"} aria-expanded={snap !== "low"}
        onPointerDown={(event: PointerEvent<HTMLButtonElement>) => { start.current = { y: event.clientY, moved: false }; setPulled(0); event.currentTarget.setPointerCapture(event.pointerId); }}
        onPointerMove={(event) => { if (pulled === null) return; const by = event.clientY - start.current.y; if (Math.abs(by) > 5) start.current.moved = true; setPulled(by); }}
        onPointerUp={() => letGo(pulled ?? 0)}
        onPointerCancel={() => setPulled(null)}
        onClick={() => { if (!start.current.moved) setSnap(snap === "low" ? "middle" : "low"); start.current.moved = false; }}
      ><i />{(yields || snap === "low") && <span>{snap === "low" ? more : "Show the map"}</span>}</button>
      <div className="content" key={view} onClick={() => snap === "low" && setSnap("middle")}>{children}</div>
      {footer && <div className="footer">{footer}</div>}
    </section>
  );
}

/** Appears when somebody has moved the map, and brings back what the page shows. */
export function Return({ scene }: { scene: CityScene }) {
  const [away, setAway] = useState(false);
  useEffect(() => {
    const canvas = document.querySelector(".city canvas")!;
    const moved = () => setAway(true), returned = () => setAway(false);
    canvas.addEventListener("moved", moved);
    canvas.addEventListener("returned", returned);
    return () => { canvas.removeEventListener("moved", moved); canvas.removeEventListener("returned", returned); };
  }, [scene]);
  return away ? <button type="button" className="follow" onClick={() => scene.goBack()}><Icon path={ICON.follow} />{scene.isFollowing ? "Follow the car" : "Centre the map"}</button> : null;
}

export function Legend() {
  return <ul className="legend"><li className="free">Free</li><li className="coming">Picking up</li><li className="riding">On a ride</li></ul>;
}

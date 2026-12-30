import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { buzz, say } from "./kit";

/** Digits that roll to their new value, like a meter in an auto. */
export function Roll({ text }: { text: string }) {
  return (
    <span className="roll">
      <span className="hidden">{text}</span>
      <span aria-hidden="true">
        {[...text].map((letter, i) => {
          const place = text.length - i;
          return /\d/.test(letter)
            ? <span className="wheel" key={`d${place}`}><span style={{ transform: `translateY(${-Number(letter)}em)`, transitionDelay: `${Math.min(6, place) * 35}ms` }}>{"0123456789".split("").map((digit) => <i key={digit}>{digit}</i>)}</span></span>
            : <span key={`c${place}${letter}`}>{letter === " " ? "\u00a0" : letter}</span>;
        })}
      </span>
    </span>
  );
}

/** Slide the knob to the end to confirm. With a keyboard or a screen reader, it is a normal button. */
export function Slide({ children, onDone }: { children: ReactNode; onDone: () => Promise<unknown> }) {
  const track = useRef<HTMLButtonElement>(null);
  const start = useRef<number | null>(null);
  const [share, setShare] = useState(0);
  const [state, setState] = useState<"idle" | "held" | "busy" | "nudge">("idle");
  const finish = async () => {
    setShare(1);
    setState("busy");
    buzz(25);
    try {
      await onDone();
    } catch (problem) {
      say(problem instanceof Error ? problem.message : "Something went wrong");
    }
    setShare(0);
    setState("idle");
  };
  const reach = (event: PointerEvent) => {
    const width = track.current!.clientWidth - 64;
    return Math.max(0, Math.min(1, (event.clientX - start.current!) / width));
  };
  return (
    <button
      ref={track} type="button" className={`slide ${state}`} style={{ "--share": share } as React.CSSProperties} disabled={state === "busy"}
      onPointerDown={(event) => { if (state === "busy") return; start.current = event.clientX; setState("held"); event.currentTarget.setPointerCapture(event.pointerId); }}
      onPointerMove={(event) => start.current !== null && setShare(reach(event))}
      onPointerUp={(event) => {
        if (start.current === null) return;
        const far = reach(event);
        start.current = null;
        if (far > 0.82) return finish();
        setShare(0);
        // Somebody who only pressed sees how it is meant.
        setState(far < 0.04 ? "nudge" : "idle");
        if (far < 0.04) setTimeout(() => setState((now) => (now === "nudge" ? "idle" : now)), 700);
      }}
      onPointerCancel={() => { start.current = null; setShare(0); setState("idle"); }}
      onKeyDown={(event: KeyboardEvent) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); if (!event.repeat) finish(); } }}
      onClick={(event) => { if (event.detail === 0 && state === "idle") finish(); }}
    >
      <span className="fill" /><span className="words">{children}</span>
      <span className="knob" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m6 5 7 7-7 7M13 5l7 7-7 7" /></svg></span>
    </button>
  );
}

/** A short road on which a vehicle moves from the start to the end. */
export function Journey({ share, children, from, to }: { share: number; children: ReactNode; from: string; to: string }) {
  return (
    <div className="journey" style={{ "--share": Math.max(0, Math.min(1, share)) } as React.CSSProperties}>
      <div className="lane" aria-hidden="true"><i /><span>{children}</span></div>
      <p><span>{from}</span><span>{to}</span></p>
    </div>
  );
}

/** How much of a wait is over, judged by the longest remaining time we have seen. */
export function useProgress(key: string, left: number | null) {
  const longest = useRef({ key, left: left ?? 0 });
  if (longest.current.key !== key) longest.current = { key, left: left ?? 0 };
  if (left !== null && left > longest.current.left) longest.current.left = left;
  return left === null || longest.current.left === 0 ? 0 : 1 - left / longest.current.left;
}

export function useCountdown(until: string | null) {
  const [left, setLeft] = useState(1);
  useEffect(() => {
    if (!until) return;
    const end = new Date(until).getTime();
    const whole = Math.max(1000, end - Date.now());
    const timer = setInterval(() => setLeft(Math.max(0, (end - Date.now()) / whole)), 100);
    return () => clearInterval(timer);
  }, [until]);
  return left;
}

const AUTO = <><path d="M10 44V29h30l3 4h13q12 2 13 11z" className="body" /><path d="M8 30V17q0-9 10-9h23q7 0 11 7l7 15h-4l-9-16H15v16z" className="roof" /><path d="M15 14h31l9 16v3H43l-3-4H15z" className="glass" /></>;
const CAB = <><path d="M4 45v-7q0-6 7-7l9-1 9-10q3-3 8-3h13q5 0 8 4l7 9 8 1q6 1 6 7v7z" className="body" /><path d="m27 30 6-8q1-2 4-2h5v10zM46 20h4q3 0 5 2l6 8H46z" className="glass" /><path d="M36 11h10v6H36z" className="roof" /></>;
const wheel = (x: number) => <g className="wheel" style={{ transformOrigin: `${x}px 45px` }}><circle cx={x} cy={45} r={7} /><path d={`M${x - 4} 45h8M${x} 41v8`} /></g>;
/** A small drawing of what you are going to ride in. */
export function Vehicle({ kind, moving = false }: { kind: "AUTO" | "CAB"; moving?: boolean }) {
  return <svg className={`vehicle${moving ? " moving" : ""}`} viewBox="0 0 82 54" aria-hidden="true"><g className="hull">{kind === "AUTO" ? AUTO : CAB}</g>{wheel(20)}{wheel(62)}</svg>;
}

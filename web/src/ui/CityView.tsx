import { useEffect, useRef, useState } from "react";
import type { CityMap } from "../city/map";
import { CityScene, type Picked } from "../city/scene";
import { live, useLive } from "../live";

/** The city behind every page. It stays while the pages in front of it change. */
export function CityView({ city, onReady, onPick }: { city: CityMap; onReady: (scene: CityScene | null) => void; onPick: (picked: Picked) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const [scene, setScene] = useState<CityScene | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [problem, setProblem] = useState(false);
  const { conditions } = useLive();

  useEffect(() => {
    let made: CityScene;
    try {
      const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
      made = new CityScene(canvas.current!, city, { labels: labels.current!, still, onPick: (picked) => pick.current(picked) });
    } catch {
      setProblem(true);
      return;
    }
    live.onCars = (cars) => made.showCars(cars);
    live.onEvents = (events) => made.showEvents(events);
    live.onSurge = (factors) => made.setSurge(factors);
    made.setSurge(live.surge);
    setScene(made);
    onReady(made);
    return () => {
      live.onCars = live.onEvents = live.onSurge = () => {};
      onReady(null);
      made.dispose();
    };
  }, [city, onReady]);
  const closed = conditions?.closedStreets.join();
  useEffect(() => { if (closed !== undefined) scene?.setClosed(closed ? closed.split(",").map(Number) : []); }, [closed, scene]);
  const rain = conditions?.settings.rain ?? false;
  useEffect(() => scene?.setRain(rain), [rain, scene]);

  return (
    <div className="city">
      <canvas ref={canvas} aria-label="Map of Hyderabad with all cars" role="img" />
      <div ref={labels} className="labels" aria-hidden="true" />
      {problem && <p className="problem">Your browser can't draw the city, because 3D graphics (WebGL) are switched off. Switch on hardware acceleration in its settings and reload the page.</p>}
    </div>
  );
}

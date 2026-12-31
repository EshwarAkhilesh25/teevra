import { useEffect, useRef, useState } from "react";
import { call, type Lab, type Report, type Settings } from "../api";
import { useLive } from "../live";
import { Lines } from "../ui/charts";
import { Button, buzz, minutes, rupees, say } from "../ui/kit";
import { Roll } from "../ui/motion";
import { Icon, ICON, Legend, Return, Sheet } from "../ui/Shell";
import { Tour, useTour, type Stop } from "../ui/Tour";
import { go } from "../router";
import { Account } from "./Account";
import type { Shared } from "./RiderApp";

const TOUR: Stop[] = [
  { target: ".figures", title: "The city in numbers", text: "How many cars are out, how many people wait, and how long it takes until they are picked up." },
  { target: ".levers", title: "You are in charge", text: "Start the rush hour, let it rain, or close a bridge, and watch how Hyderabad copes." },
  { target: ".parts", title: "Look deeper", text: "Behind Waiting are the charts. Behind Servers, you can crash one of them and see who takes over." },
];
const PARTS = ["Levers", "Waiting", "Servers"] as const;

export function ControlRoom({ setLab, ...shared }: Shared & { setLab: (lab: Lab) => void }) {
  const { me, path, scene, listen, lab } = shared;
  const { report, conditions, server, roundTrip } = useLive();
  const [part, setPart] = useState<(typeof PARTS)[number]>("Levers");
  const [closing, setClosing] = useState(false);
  const tour = useTour("control", me.id, report !== null);
  useEffect(() => { document.title = "Teevra Control"; scene.overview(); scene.clearTop = innerWidth < 760 ? 100 : 76; return () => { scene.clearTop = 0; }; }, [scene]);
  // Each part shows on the map what it talks about.
  const zones = part === "Servers" && path === "/control";
  useEffect(() => scene.showLayers({ surge: !zones, zones }), [scene, zones]);

  // Every server keeps its colour, whoever else comes or goes.
  const known = useRef<string[]>([]);
  report?.zones.forEach((zone) => { if (zone.owner && !known.current.includes(zone.owner)) known.current = [...known.current, zone.owner].sort(); });
  const owners = report?.zones.map((zone) => (zone.owner ? known.current.indexOf(zone.owner) : -1)).join();
  useEffect(() => { if (owners) scene.setZones(owners.split(",").map(Number)); }, [scene, owners]);

  const closed = conditions?.closedStreets;
  useEffect(() => {
    if (!closing || !closed) return;
    return listen(({ street }) => {
      const open = closed.includes(street);
      call("PUT", `/control/streets/${street}`, { closed: !open }).then(() => { buzz(20); say(open ? "The street is open again" : "Street closed. Cars are finding other ways"); }, (error: Error) => say(error.message));
    });
  }, [listen, closing, closed]);
  useEffect(() => { document.body.classList.toggle("closing", closing); return () => document.body.classList.remove("closing"); }, [closing]);

  if (path === "/account") return <Sheet scene={scene} label="You" view="account"><Account {...shared} tour={() => { go("/control"); tour.start(); }} /></Sheet>;
  if (!report || !conditions) return null;
  const { totals } = report;
  return (
    <>
      <dl className="figures">
        <Figure name="On the road" value={totals.online.toLocaleString("en-IN")} />
        <Figure name="Free" value={totals.free.toLocaleString("en-IN")} />
        <Figure name="Waiting" value={totals.waiting.toLocaleString("en-IN")} />
        <Figure name="Riding" value={totals.underway.toLocaleString("en-IN")} />
        <Figure name="Until pickup" value={totals.waitSeconds ? minutes(totals.waitSeconds) : "–"} />
        <Figure name="Fares, last hour" value={rupees(totals.revenuePaise)} />
      </dl>
      <Sheet scene={scene} label="Controls" view="control" yields aside={closing} more="Show the controls">
        <div className="parts" role="tablist" aria-label="Control room">{PARTS.map((name) => <button key={name} role="tab" aria-selected={part === name} onClick={() => setPart(name)}>{name}</button>)}</div>
        <div role="tabpanel" aria-label={part} key={part} className="part">
          {part === "Levers" && <Levers most={lab?.maxDrivers ?? 3000} settings={conditions.settings} closed={closed!} closing={closing} setClosing={setClosing} />}
          {part === "Waiting" && <Waiting report={report} />}
          {part === "Servers" && <Servers report={report} lab={lab} setLab={setLab} colors={known.current} current={server} roundTrip={roundTrip} />}
        </div>
      </Sheet>
      {closing && <p className="closer" role="status"><span>Press a street or bridge on the map to close or open it.</span><button type="button" className="button small" onClick={() => setClosing(false)}>Done</button></p>}
      <Return scene={scene} />
      <Legend />
      {tour.running && <Tour stops={TOUR} onEnd={tour.end} />}
    </>
  );
}

const Figure = ({ name, value }: { name: string; value: string }) => <div><dt>{name}</dt><dd><Roll text={value} /></dd></div>;

function Levers({ most, settings, closed, closing, setClosing }: { most: number; settings: Settings; closed: number[]; closing: boolean; setClosing: (closing: boolean) => void }) {
  const [draft, setDraft] = useState(settings);
  const timer = useRef(0);
  const touched = useRef(0);
  // Others may turn the same levers. Their changes are shown, unless we are just moving one.
  useEffect(() => { if (Date.now() - touched.current > 1500) setDraft(settings); }, [settings]);
  const change = (part: Partial<Settings>) => {
    const next = { ...draft, ...part };
    setDraft(next);
    touched.current = Date.now();
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => call("PUT", "/control/settings", next).catch((error: Error) => say(error.message)), 250);
  };
  return (
    <div className="levers">
      <div className="tiles">
        <button aria-pressed={draft.rushHour} onClick={() => change({ rushHour: !draft.rushHour })}><Icon path={ICON.rush} />Rush hour</button>
        <button aria-pressed={draft.rain} onClick={() => change({ rain: !draft.rain })}><Icon path={ICON.rain} />Heavy rain</button>
        <button aria-pressed={closing} onClick={() => setClosing(!closing)}><Icon path={ICON.close} />Close a street</button>
      </div>
      {closed.length > 0 && <p>{closed.length} {closed.length === 1 ? "street is" : "streets are"} closed. <Button className="plain" onPress={async () => { for (const street of closed) await call("PUT", `/control/streets/${street}`, { closed: false }); }}>Open {closed.length === 1 ? "it" : "all"}</Button></p>}
      <label>Drivers <output><Roll text={draft.drivers.toLocaleString("en-IN")} /></output><input type="range" min={100} max={most} step={100} value={draft.drivers} style={{ "--at": (draft.drivers - 100) / (most - 100) } as React.CSSProperties} onChange={(event) => change({ drivers: Number(event.target.value) })} /></label>
      <label>New passengers per second <output><Roll text={String(draft.demand)} /></output><input type="range" min={0} max={30} step={1} value={draft.demand} style={{ "--at": draft.demand / 30 } as React.CSSProperties} onChange={(event) => change({ demand: Number(event.target.value) })} /></label>
      <p className="soft">Glowing towers on the map show where prices rise.</p>
    </div>
  );
}

function Waiting({ report }: { report: Report }) {
  const { seconds, simpleSeconds, slowestMillis } = report.matching;
  const saved = simpleSeconds - seconds;
  return (
    <>
      <Lines title="Requests and arrivals" series={[{ name: "Asked", values: report.moments.map((m) => m.requested), className: "one" }, { name: "Arrived", values: report.moments.map((m) => m.completed), className: "two" }]} />
      <Lines title="Time until pickup" format={(value) => (value ? minutes(value) : "–")} series={[{ name: "Wait", values: report.moments.map((m) => m.waitSeconds), className: "one" }]} />
      <h2>Who picks up whom</h2>
      <p>{simpleSeconds === 0 ? "Counting begins with the first rides." : saved < 60
        ? "Lately, taking the nearest car in turn would have been just as good. Raise the number of passengers to see a difference."
        : <>In the last five minutes, choosing for everybody at once saved <b>{Math.round(saved / 60).toLocaleString("en-IN")} minutes</b> of waiting, or {((saved / simpleSeconds) * 100).toFixed(1)}%, compared with giving each passenger the nearest car in turn.</>}</p>
      {slowestMillis > 0 && <p className="soft">The slowest decision took {slowestMillis.toFixed(0)} ms.</p>}
    </>
  );
}

function Servers({ report, lab, setLab, colors, current, roundTrip }: { report: Report; lab: Lab | null; setLab: (lab: Lab) => void; colors: string[]; current: string; roundTrip: number | null }) {
  // The hosted demo has demo accounts, but no servers that visitors may crash.
  const inLab = !!lab?.servers.length;
  useEffect(() => {
    if (!inLab) return;
    const timer = setInterval(() => call<Lab>("GET", "/lab").then(setLab, () => {}), 1000);
    return () => clearInterval(timer);
  }, [inLab, setLab]);
  const list = inLab ? lab!.servers : report.servers.map((name) => ({ name, running: true }));
  const running = list.filter((server) => server.running).length;
  const { audit } = report;
  const mistakes = audit.doubleBooked + audit.disagreeing + audit.outOfOrder;
  return (
    <>
      <p>Each server looks after the part of the city that has its colour.</p>
      <ul className="servers">
        {list.map((server, i) => {
          const zones = report.zones.filter((zone) => zone.owner === server.name).length;
          return (
            <li key={server.name} className={server.running ? `zone-${Math.max(0, colors.indexOf(server.name)) % 5}` : "off"}>
              <i /><span><b>{server.name}</b><small>{!server.running ? "Stopped" : `${zones} of ${report.zones.length} zones`}{server.name === current && server.running && ", yours"}</small></span>
              {inLab && <Button className="button small quiet" disabled={server.running && running === 1} onPress={() => { buzz(80); return call("PUT", `/lab/servers/${i}`, { running: !server.running }); }}>{server.running ? "Crash" : "Start"}</Button>}
            </li>
          );
        })}
      </ul>
      <div className={`audit ${mistakes ? "bad" : "good"}`}>
        <h2>{mistakes ? "Something is wrong" : "Nothing went wrong"}</h2>
        <p>{mistakes ? `${audit.doubleBooked} drivers have two rides, ${audit.disagreeing} records disagree and ${audit.outOfOrder} rides skipped a step.` : "Every ten seconds, all records are searched for drivers with two rides, contradictions and rides that skipped a step. There are none."}</p>
      </div>
      {roundTrip !== null && <p className="soft">A message there and back takes {roundTrip < 10 ? roundTrip.toFixed(1) : Math.round(roundTrip)} ms.</p>}
    </>
  );
}

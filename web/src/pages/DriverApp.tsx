import { useEffect, useRef, useState } from "react";
import { call, type DriverView, type Kind, type Trip } from "../api";
import { useLive } from "../live";
import { ago, Button, buzz, kilometers, minutes, rupees, say } from "../ui/kit";
import { Journey, Roll, useCountdown, useProgress, Vehicle } from "../ui/motion";
import { FollowButton, Sheet } from "../ui/Shell";
import { Tour, useTour, type Stop } from "../ui/Tour";
import { go } from "../router";
import { Account } from "./Account";
import type { Shared } from "./RiderApp";

const TOUR: Stop[] = [
  { target: ".sheet", title: "Your shift", text: "Choose what you drive and go online. The first request usually comes within a minute." },
  { target: ".labels", title: "Go where it's busy", text: "Glowing towers show where many people want a car and prices are higher. While you are free, press the map to drive there." },
  { target: ".tabs", title: "Your money", text: "Behind Earnings, you find what you have earned and all your rides." },
];

export function DriverApp(shared: Shared) {
  const { me, path, city, scene, listen } = shared;
  const { driver: view } = useLive();
  const tour = useTour("drive", me.id, view !== null);
  const trip = view?.trip ?? null;
  const online = view !== null && view.driver.status !== "OFFLINE";
  useEffect(() => { document.title = "Teevra Driver"; scene.showLayers({ surge: true, zones: false }); }, [scene]);

  const mine = view?.driver.id ?? null;
  useEffect(() => { scene.follow(online ? mine : null, "You"); if (!online) scene.overview(); return () => scene.follow(null); }, [scene, mine, online]);
  const pins = trip ? `${trip.pickup.junction},${trip.dropoff.junction}` : "";
  useEffect(() => {
    if (!trip) return;
    scene.setPins([{ junction: trip.pickup.junction, sort: "pickup", label: trip.rider }, { junction: trip.dropoff.junction, sort: "dropoff", label: trip.dropoff.name }]);
    return () => { scene.setPins([]); scene.setRoute(null); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, pins]);
  useEffect(() => { if (trip) scene.setRoute(trip.route); }, [scene, trip]);
  // What the last ride brought, until the next request comes.
  const last = useRef<Trip | null>(null);
  const [done, setDone] = useState<Trip | null>(null);
  useEffect(() => {
    // The next request may come at once, also from somebody else.
    if (last.current?.status === "RIDING" && trip?.id !== last.current.id) { setDone(last.current); buzz(60, 80, 140); scene.celebrate(last.current.dropoff.junction); }
    last.current = trip;
  }, [trip, scene]);
  useEffect(() => {
    if (!done) return;
    const timer = setTimeout(() => setDone(null), 9000);
    return () => clearTimeout(timer);
  }, [done]);
  const offered = trip?.status === "OFFERED" ? trip.id : null;
  useEffect(() => { if (offered) buzz(200, 120, 200); }, [offered]);

  const free = view?.driver.status === "FREE";
  useEffect(() => {
    if (!free) return;
    return listen(({ junction }) => {
      call("PUT", "/driver/goal", { junction }).then(() => { scene.lead(); say(`Driving to ${city.describe(junction)}`); }, (error: Error) => say(error.message));
    });
  }, [listen, free, city, scene]);

  const [name, content] = path === "/account" ? ["account", <Account key="a" {...shared} tour={() => { go("/drive"); tour.start(); }} />]
    : path === "/earnings" ? ["earnings", <Earnings key="e" view={view} />]
    : !view ? ["loading", <p key="l">One moment</p>]
    : offered ? [offered, <Offer key="o" trip={trip!} />]
    : trip ? [`work${trip.status}`, <Work key="w" trip={trip} />]
    : [online ? "online" : "offline", <Idle key="i" view={view} online={online}/>];
  return (
    <>
      <Sheet scene={scene} label="Your work" view={name as string}>
        {done && path === "/drive" && <div className="earned" role="status"><p>Ride finished. You earned</p><b>{rupees(done.farePaise)}</b></div>}
        {content}
        {view && path === "/drive" && !offered && <dl className="day"><div><dt>Earned</dt><dd><Roll text={rupees(view.todayPaise)} /></dd></div><div><dt>Rides</dt><dd><Roll text={String(view.todayTrips)} /></dd></div><div><dt>Rating</dt><dd>{view.driver.rating.toFixed(1)}</dd></div></dl>}
      </Sheet>
      <FollowButton scene={scene} active={online && path === "/drive"} />
      {tour.running && path === "/drive" && <Tour stops={TOUR} onEnd={tour.end} />}
    </>
  );
}

function Idle({ view, online }: { view: DriverView; online: boolean }) {
  const [kind, setKind] = useState<Kind>(view.driver.kind);
  if (online) {
    return (
      <>
        <h1 role="status">Waiting for a request</h1>
        <div className="seeking" aria-hidden="true"><i /></div>
        <p>It comes by itself. Until then, press the map to drive to a busier place.</p>
        <Button className="button quiet wide" onPress={() => call("PUT", "/driver/presence", { online: false, kind })}>Go offline</Button>
      </>
    );
  }
  return (
    <>
      <h1>Good evening, {view.driver.name.split(" ")[0]}</h1>
      <p>What are you driving tonight?</p>
      <div className="choices" role="radiogroup" aria-label="What are you driving?">
        {(["AUTO", "CAB"] as const).map((each) => <button key={each} role="radio" aria-checked={each === kind} onClick={() => setKind(each)}><Vehicle kind={each} moving={each === kind} /><b>{each === "AUTO" ? "Auto" : "Cab"}</b><small>{each === "AUTO" ? "More requests" : "Higher fares"}</small></button>)}
      </div>
      <Button className="button wide go" onPress={() => call("PUT", "/driver/presence", { online: true, kind })}>Go online</Button>
      <p className="soft">If you leave a request unanswered, you go offline again.</p>
    </>
  );
}

function Offer({ trip }: { trip: Trip }) {
  const left = useCountdown(trip.offerUntil);
  const answer = (accept: boolean) => call("POST", `/driver/offers/${trip.id}/answer`, { accept });
  return (
    <div className="offer">
      <h1 role="alert">{trip.rider} needs a ride</h1>
      <div className="dial"><svg viewBox="0 0 120 120" aria-hidden="true"><circle cx={60} cy={60} r={54} /><circle cx={60} cy={60} r={54} pathLength={100} strokeDasharray={`${left * 100} 100`} className={left < 0.3 ? "late" : ""} /></svg><p className="price"><Roll text={rupees(trip.farePaise)} /></p></div>
      <p className="center"><b>{trip.pickup.name}</b> to <b>{trip.dropoff.name}</b></p>
      <p className="center soft">{trip.etaSeconds !== null && `${minutes(trip.etaSeconds)} to the passenger, then `}{kilometers(trip.meters)}{trip.surge > 1 && `. Pays ${trip.surge}× the usual price`}</p>
      <div className="answer"><Button className="button quiet" onPress={() => answer(false)}>No, thanks</Button><Button onPress={() => answer(true)}>Accept</Button></div>
    </div>
  );
}

function Work({ trip }: { trip: Trip }) {
  const progress = useProgress(`${trip.id}${trip.status}`, trip.etaSeconds);
  const riding = trip.status === "RIDING";
  return (
    <>
      <p className="soft" role="status">{trip.status === "ASSIGNED" ? `Pick up ${trip.rider}` : trip.status === "ARRIVED" ? `At ${trip.pickup.name}` : `${trip.rider} is on board`}</p>
      <h1 className="eta">{trip.status === "ARRIVED" ? `${trip.rider} is getting in` : trip.etaSeconds === null ? "On the way" : trip.etaSeconds < 60 ? "Almost there" : <Roll text={minutes(trip.etaSeconds)} />}</h1>
      <Journey share={trip.status === "ARRIVED" ? 1 : progress} from={riding ? trip.pickup.name : "You"} to={riding ? trip.dropoff.name : trip.pickup.name}><Vehicle kind={trip.kind} moving={trip.status !== "ARRIVED"} /></Journey>
      <p className="total"><span className="soft">You earn</span><b>{rupees(trip.farePaise)}</b></p>
      <p className="soft">In this city the car steers itself. Lean back.</p>
    </>
  );
}

function Earnings({ view }: { view: DriverView | null }) {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  useEffect(() => { call<Trip[]>("GET", "/driver/trips").then(setTrips, (error: Error) => say(error.message)); }, [view?.todayTrips]);
  return (
    <>
      <h1>Earnings</h1>
      <div><p className="soft">In the last twelve hours, with {view?.todayTrips ?? 0} {view?.todayTrips === 1 ? "ride" : "rides"}</p><p className="price"><Roll text={rupees(view?.todayPaise ?? 0)} /></p></div>
      {trips?.length === 0 && <><p>Go online and accept a request. Every ride you finish is listed here.</p><button type="button" className="button wide" onClick={() => go("/drive")}>Start driving</button></>}
      <ul className="rows">{trips?.map((ride) => <li key={ride.id} className="row"><Vehicle kind={ride.kind} /><span><b>{ride.rider} to {ride.dropoff.name}</b><small>{ago(ride.endedAt!)}, {kilometers(ride.meters)}</small></span><span className="right"><b>{rupees(ride.farePaise)}</b>{ride.stars && <small aria-label={`${ride.stars} of 5 stars`}>{"★".repeat(ride.stars)}</small>}</span></li>)}</ul>
    </>
  );
}

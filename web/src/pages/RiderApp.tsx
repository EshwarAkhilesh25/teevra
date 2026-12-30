import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call, type Me, type Quote, type Quotes, type Trip } from "../api";
import type { CityMap } from "../city/map";
import type { CityScene, Picked } from "../city/scene";
import { useLive } from "../live";
import { ago, Button, buzz, kilometers, minutes, rupees, say } from "../ui/kit";
import { Journey, Roll, Slide, useProgress, Vehicle } from "../ui/motion";
import { FollowButton, Legend, Sheet } from "../ui/Shell";
import { Tour, useTour, type Stop } from "../ui/Tour";
import { Account } from "./Account";

export type Shared = { me: Me; path: string; city: CityMap; scene: CityScene; listen: (pick: (picked: Picked) => void) => () => void; leave: () => Promise<void> };

const TOUR: Stop[] = [
  { target: ".sheet", title: "Where to?", text: "Choose where you want to go. Type a name, or simply press a place on the map." },
  { target: ".labels", title: "Hyderabad, live", text: "Every light is a car on a real route. Drag to move and pinch or scroll to come closer. With two fingers or the right mouse button, you can turn the city." },
  { target: ".legend", title: "What the colours mean", text: "Free cars, cars on their way to somebody, and cars with a passenger." },
];

export function RiderApp({ me, path, city, scene, listen, leave }: Shared) {
  const { trip } = useLive();
  const [seen, setSeen] = useState<string | null>(null);
  const tour = useTour("ride", me.id, true);
  // How a ride ended is news only for those who were watching.
  const watched = useRef<string | null>(null);
  if (trip && !trip.endedAt) watched.current = trip.id;
  const current = trip && trip.id !== seen && (!trip.endedAt || trip.id === watched.current) ? trip : null;
  useEffect(() => { document.title = "Teevra"; scene.showLayers({ surge: false, zones: false }); }, [scene]);

  // The car, the way and the pins of the current ride.
  const riding = current && !current.endedAt ? current : null;
  const driver = riding?.driver?.id ?? null;
  const pins = riding ? `${riding.pickup.junction},${riding.dropoff.junction}` : "";
  useEffect(() => {
    if (!riding) return;
    scene.setPins([{ junction: riding.pickup.junction, sort: "pickup", label: "You" }, { junction: riding.dropoff.junction, sort: "dropoff", label: riding.dropoff.name }]);
    return () => { scene.setPins([]); scene.setRoute(null); };
    // The names never change while the places stay the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, pins]);
  const searching = riding !== null && driver === null ? riding.pickup.junction : null;
  useEffect(() => {
    scene.search(searching);
    if (searching !== null) scene.fly({ x: scene.X(city.x(searching)), z: scene.Z(city.y(searching)), distance: 150, tilt: 0.8, turn: 0 }, 1.6, 0.06);
    return () => scene.search(null);
  }, [scene, city, searching]);
  useEffect(() => { if (driver !== null) buzz(40, 60, 40); scene.follow(driver, "Your car"); return () => scene.follow(null); }, [scene, driver]);
  useEffect(() => { if (riding) scene.setRoute(riding.driver ? riding.route : null); }, [scene, riding]);
  const arrived = current?.status === "COMPLETED" ? current.id : null;
  useEffect(() => {
    if (!arrived || !trip) return;
    buzz(60, 80, 140);
    scene.celebrate(trip.dropoff.junction);
    scene.fly({ x: scene.X(city.x(trip.dropoff.junction)), z: scene.Z(city.y(trip.dropoff.junction)), distance: 105, tilt: 1.02, turn: 0.4 }, 1.5, 0.05);
    // Once per ride, and not for every message about it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arrived]);

  const [view, content] = path === "/account" ? ["account", <Account key="a" me={me} leave={leave} tour={tour.start} />]
    : path === "/trips" ? ["trips", <Trips key="t" />]
    : !current ? ["plan", <Plan key="p" city={city} scene={scene} listen={listen} />]
    : current.endedAt ? ["ended", <Ended key="e" trip={current} onDone={() => setSeen(current.id)} />]
    : [current.driver ? "underway" : "searching", <Underway key="u" trip={current} />];
  return (
    <>
      <Sheet scene={scene} label="Your ride" view={view as string}>{content}</Sheet>
      <FollowButton scene={scene} active={driver !== null} />
      <Legend />
      {tour.running && path === "/ride" && <Tour stops={TOUR} onEnd={tour.end} />}
    </>
  );
}

function Trips() {
  const [trips, setTrips] = useState<Trip[] | null>(null);
  useEffect(() => { call<Trip[]>("GET", "/trips").then(setTrips, (error: Error) => say(error.message)); }, []);
  return (
    <>
      <h1>Trips</h1>
      {trips?.length === 0 && <p className="soft">Your rides will appear here after the first one.</p>}
      <ul className="trips">{trips?.map((ride) => (
        <li key={ride.id}><Vehicle kind={ride.kind} /><span><b>{ride.dropoff.name}</b><small>from {ride.pickup.name}, {ago(ride.requestedAt)}</small></span><span className="right"><b>{ride.status === "COMPLETED" ? rupees(ride.farePaise) : ride.endedAt ? "Not taken" : "Now"}</b>{ride.stars && <small>{"★".repeat(ride.stars)}<span className="hidden"> of 5 stars</span></small>}</span></li>
      ))}</ul>
    </>
  );
}

/* ---------- choosing ---------- */

const IDEAS = ["Charminar", "Cyber Towers", "Golconda Fort", "Secunderabad Station", "Cable Bridge"];

function Plan({ city, scene, listen }: { city: CityMap; scene: CityScene; listen: Shared["listen"] }) {
  const find = (name: string) => city.drawing.places.find((place) => place.name === name)!.junction;
  const [pickup, setPickup] = useState<number>(() => find("Panjagutta"));
  const [dropoff, setDropoff] = useState<number | null>(null);
  const [next, setNext] = useState<"pickup" | "dropoff">("dropoff");
  const [quotes, setQuotes] = useState<Quotes | null>(null);
  const [chosen, setChosen] = useState<Quote["kind"]>("AUTO");
  const [problem, setProblem] = useState("");
  const [round, setRound] = useState(0);
  const choose = useCallback((sort: "pickup" | "dropoff", junction: number) => {
    if (sort === "pickup") setPickup(junction);
    else setDropoff(junction);
    setNext("dropoff");
  }, []);

  useEffect(() => listen(({ junction }) => choose(next, junction)), [listen, choose, next]);
  useEffect(() => {
    scene.setPins([{ junction: pickup, sort: "pickup", label: "You" }, ...(dropoff === null ? [] : [{ junction: dropoff, sort: "dropoff" as const, label: city.describe(dropoff) }])]);
    if (dropoff !== null) scene.frameJunctions([pickup, dropoff]);
    else scene.fly({ x: scene.X(city.x(pickup)), z: scene.Z(city.y(pickup)), distance: 230, tilt: 0.82, turn: 0 }, 1.6);
    return () => scene.setPins([]);
  }, [scene, city, pickup, dropoff]);

  // A new price for every new way, and again before the old one expires.
  useEffect(() => {
    setQuotes(null);
    setProblem("");
    scene.setRoute(null);
    if (dropoff === null) return;
    let current = true;
    call<Quotes>("POST", "/quotes", { pickup, dropoff }).then(
      (found) => { if (current) { setQuotes(found); scene.setRoute(found.route); } },
      (error: Error) => current && setProblem(error.message),
    );
    const timer = setTimeout(() => setRound((r) => r + 1), 100_000);
    return () => { current = false; clearTimeout(timer); scene.setRoute(null); };
  }, [scene, pickup, dropoff, round]);

  const quote = quotes?.choices.find((choice) => choice.kind === chosen);
  return (
    <>
      <h1>Where to?</h1>
      <div className="places">
        <PlaceField label="From" city={city} value={pickup} onFocus={() => setNext("pickup")} onChoose={(junction) => choose("pickup", junction)} />
        <PlaceField label="To" city={city} value={dropoff} onFocus={() => setNext("dropoff")} onChoose={(junction) => choose("dropoff", junction)} />
      </div>
      {dropoff === null && <div className="ideas">{IDEAS.map((name) => <button key={name} onClick={() => choose("dropoff", find(name))}>{name}</button>)}</div>}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      {dropoff !== null && !problem && !quote && <div className="choices waiting" role="status"><span className="hidden">Looking for the best way</span><i /><i /></div>}
      {quotes && quote && (
        <>
          <div className="choices" role="radiogroup" aria-label="Kind of car">
            {quotes.choices.map((choice) => (
              <button key={choice.kind} role="radio" aria-checked={choice.kind === chosen} onClick={() => setChosen(choice.kind)}>
                <Vehicle kind={choice.kind} moving={choice.kind === chosen} />
                <b>{choice.kind === "AUTO" ? "Auto" : "Cab"}</b><strong>{rupees(choice.farePaise)}</strong>
                <small>{choice.pickupSeconds === null ? "None nearby" : `${minutes(choice.pickupSeconds)} away`}</small>
              </button>
            ))}
          </div>
          <p className="soft">{kilometers(quote.meters)}, about {minutes(quote.seconds)}{quote.surge > 1 && <b className="surged">. {quote.surge}× price, because many people want a car here</b>}</p>
          <Slide onDone={async () => {
            try {
              await call("POST", "/trips", { quote: quote.id });
            } catch (error) {
              setRound(round + 1);
              throw error;
            }
          }}>Slide to book for <Roll text={rupees(quote.farePaise)} /></Slide>
        </>
      )}
    </>
  );
}

function PlaceField({ label, city, value, onFocus, onChoose }: { label: string; city: CityMap; value: number | null; onFocus: () => void; onChoose: (junction: number) => void }) {
  const [text, setText] = useState<string | null>(null);
  const [marked, setMarked] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const found = useMemo(() => city.drawing.places.filter((place) => place.name.toLowerCase().includes((text ?? "").trim().toLowerCase())).slice(0, 6), [city, text]);
  const open = text !== null;
  const id = `places-${label}`;
  const choose = (junction: number) => { onChoose(junction); setText(null); input.current?.blur(); };
  return (
    <div className={`field ${label.toLowerCase()}`}>
      <label htmlFor={`${id}-input`}>{label}</label>
      <input
        ref={input} id={`${id}-input`} role="combobox" aria-expanded={open} aria-controls={id} aria-autocomplete="list" aria-activedescendant={open && found[marked] ? `${id}-${marked}` : undefined} autoComplete="off" enterKeyHint="done"
        placeholder={label === "To" ? "Search, or press the map" : ""} value={text ?? (value === null ? "" : city.describe(value))}
        onFocus={() => { onFocus(); setText(""); setMarked(0); }} onBlur={() => setTimeout(() => setText(null), 120)}
        onChange={(event) => { setText(event.target.value); setMarked(0); }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); setMarked(Math.min(found.length - 1, marked + 1)); }
          if (event.key === "ArrowUp") { event.preventDefault(); setMarked(Math.max(0, marked - 1)); }
          if (event.key === "Enter" && found[marked]) choose(found[marked].junction);
          if (event.key === "Escape") input.current?.blur();
        }}
      />
      {open && (
        <ul id={id} role="listbox" aria-label="Places">
          {found.map((place, i) => <li key={place.name} id={`${id}-${i}`} role="option" aria-selected={i === marked} onPointerDown={(event) => { event.preventDefault(); choose(place.junction); }}>{place.name}</li>)}
          {found.length === 0 && <li className="soft">Not on the list. Press the map instead.</li>}
        </ul>
      )}
    </div>
  );
}

/* ---------- riding ---------- */

function Underway({ trip }: { trip: Trip }) {
  const progress = useProgress(`${trip.id}${trip.status}`, trip.etaSeconds);
  const cancel = <Button className="button quiet" onPress={() => call("POST", `/trips/${trip.id}/cancellation`)}>Cancel this ride</Button>;
  if (!trip.driver) {
    return (
      <>
        <h1 role="status">Finding your driver</h1>
        <div className="seeking" aria-hidden="true"><i /></div>
        <p>We are asking whoever can reach {trip.pickup.name} fastest. This takes a few seconds.</p>
        {cancel}
      </>
    );
  }
  const close = trip.etaSeconds !== null && trip.etaSeconds < 60;
  const riding = trip.status === "RIDING";
  return (
    <>
      <p className="soft" role="status">{riding ? `On the way to ${trip.dropoff.name}` : trip.status === "ARRIVED" ? `At ${trip.pickup.name}` : `${trip.driver.name} is on the way to you`}</p>
      <h1 className="eta">{trip.status === "ARRIVED" ? "Hop in" : trip.etaSeconds === null ? "On the way" : close ? "Almost there" : <Roll text={minutes(trip.etaSeconds)} />}</h1>
      <Journey share={trip.status === "ARRIVED" ? 1 : progress} from={riding ? trip.pickup.name : trip.driver.name} to={riding ? trip.dropoff.name : trip.pickup.name}><Vehicle kind={trip.driver.kind} moving={trip.status !== "ARRIVED"} /></Journey>
      <div className="driver-card"><span className="face" aria-hidden="true">{trip.driver.name[0]}</span><span><b>{trip.driver.name}</b><small>★ {trip.driver.rating.toFixed(1)}</small></span><span className="plate">{trip.driver.plate}</span></div>
      <p className="total"><span className="soft">You pay</span><b>{rupees(trip.farePaise)}</b></p>
      {!riding && cancel}
    </>
  );
}

function Ended({ trip, onDone }: { trip: Trip; onDone: () => void }) {
  const [hover, setHover] = useState(0);
  if (trip.status !== "COMPLETED") {
    return (
      <>
        <h1>{trip.status === "CANCELLED" ? "Ride cancelled" : "Nobody was free"}</h1>
        <p>{trip.status === "CANCELLED" ? "It cost you nothing." : "All drivers nearby were busy. Try again in a moment, or choose the other kind of car."}</p>
        <Button className="button wide" onPress={onDone}>Plan a new ride</Button>
      </>
    );
  }
  return (
    <>
      <h1>You have arrived</h1>
      <p className="price"><Roll text={rupees(trip.farePaise)} /></p>
      <p className="soft">{kilometers(trip.meters)} to {trip.dropoff.name}. This is a demonstration, so nobody charges you.</p>
      {trip.driver && (
        <fieldset className="stars" onPointerLeave={() => setHover(0)}>
          <legend>{trip.stars ? `Thank you for rating ${trip.driver.name}` : `How was the ride with ${trip.driver.name}?`}</legend>
          {[1, 2, 3, 4, 5].map((star) => (
            <button key={star} type="button" disabled={trip.stars !== null} className={star <= (trip.stars ?? hover) ? "on" : ""} style={{ transitionDelay: `${star * 35}ms` }} aria-label={`${star} of 5 stars`} onPointerEnter={() => setHover(star)} onClick={() => { buzz(15); call("PUT", `/trips/${trip.id}/rating`, { stars: star }).catch((error: Error) => say(error.message)); }}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3 6.7 7.3.8-5.4 5 1.5 7.2L12 18l-6.4 3.7 1.5-7.2-5.4-5L9 8.7z" /></svg>
            </button>
          ))}
        </fieldset>
      )}
      <Button className="button wide" onPress={onDone}>Plan a new ride</Button>
    </>
  );
}

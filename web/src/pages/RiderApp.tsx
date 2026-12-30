import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { call, type Quote, type Quotes, type Trip } from "../api";
import type { CityMap } from "../city/map";
import type { CityScene, Picked } from "../city/scene";
import { live, useLive } from "../live";
import { back, go } from "../router";
import { ago, Button, buzz, clock, Dialog, kilometers, minutes, rupees, say } from "../ui/kit";
import { Journey, Roll, Slide, useProgress, Vehicle } from "../ui/motion";
import { FollowButton, Icon, ICON, Legend, Sheet, StepHead } from "../ui/Shell";
import { Tour, useTour, type Stop } from "../ui/Tour";
import { Account, type AccountProps } from "./Account";

export type Shared = AccountProps & { path: string; city: CityMap; scene: CityScene; listen: (pick: (picked: Picked) => void) => () => void };
type End = "pickup" | "dropoff";
type Plan = { pickup: number; dropoff: number | null; editing: End };

const TOUR: Stop[] = [
  { target: ".searchbox", title: "Where to?", text: "Press here to search, choose a place below, or press anywhere on the map." },
  { target: ".labels", title: "Hyderabad, live", text: "Every light is a car on a real route. Drag to move, pinch or scroll to come closer." },
  { target: ".tabs", title: "Everything else", text: "Your trips and receipts, your account, and a guide with pictures." },
];

const KEY = "teevra.plan";
/** The plan survives a reload, but not the end of the visit. */
function remembered(city: CityMap): Plan {
  const start = city.drawing.places.find((place) => place.name === "Panjagutta")?.junction ?? 0;
  try {
    const plan = JSON.parse(sessionStorage.getItem(KEY) ?? "") as Plan;
    if (plan.pickup < city.count && (plan.dropoff ?? 0) < city.count) return { ...plan, editing: "dropoff" };
  } catch { /* Then we start from the beginning. */ }
  return { pickup: start, dropoff: null, editing: "dropoff" };
}

export function RiderApp(shared: Shared) {
  const { me, path, city, scene, listen } = shared;
  const { trip } = useLive();
  const [seen, setSeen] = useState<string | null>(null);
  const [plan, setPlan] = useState<Plan>(() => remembered(city));
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const tour = useTour("ride", me.id, true);
  // How a ride ended is news only for those who were watching.
  const watched = useRef<string | null>(null);
  if (trip && !trip.endedAt) watched.current = trip.id;
  const current = trip && trip.id !== seen && (!trip.endedAt || trip.id === watched.current) ? trip : null;
  useEffect(() => { document.title = "Teevra"; scene.showLayers({ surge: false, zones: false }); }, [scene]);
  useEffect(() => { try { sessionStorage.setItem(KEY, JSON.stringify(plan)); } catch { /* It lasts until the page is closed. */ } }, [plan]);
  // Finished rides are the source of "places you know", so they are read again after each one.
  const ended = trip?.endedAt ? `${trip.id}${trip.stars}` : "";
  useEffect(() => { call<Trip[]>("GET", "/trips").then(setTrips, () => {}); }, [ended]);

  const step = path.startsWith("/ride") ? path.slice(6) : "";
  // While a ride is underway, there is nothing to plan.
  useEffect(() => { if (current && step) go("/ride", true); }, [current?.id, step]);
  useEffect(() => { if (step === "options" && plan.dropoff === null) go("/ride", true); }, [step, plan.dropoff]);

  const riding = current && !current.endedAt ? current : null;
  useRideOnMap(scene, city, riding, current, trip);
  useEffect(() => { if (!riding) setCancelling(false); }, [riding]);

  const choose = useCallback((end: End, junction: number) => {
    const next = { ...plan, [end]: junction, editing: "dropoff" as End };
    if (next.pickup === next.dropoff) return say("Choose two different places");
    setPlan(next);
    if (next.dropoff === null) return end === "pickup" ? go("/ride", true) : undefined;
    // The way back leads home and not through the search again.
    go("/ride/options", location.pathname !== "/ride");
  }, [plan]);
  const edit = (editing: End) => { setPlan({ ...plan, editing }); go("/ride/search", step === "map"); };

  const map = { city, scene, listen };
  const screen = path === "/account" ? { view: "account", content: <Account {...shared} tour={() => { go("/ride"); tour.start(); }} /> }
    : path === "/trips" ? { view: "trips", content: <Trips trips={trips} /> }
    : path.startsWith("/trips/") ? { view: path, content: <TripDetail key={path} trip={trips?.find((each) => path.endsWith(each.id))} loaded={trips !== null} scene={scene} again={(pickup, dropoff) => { setPlan({ pickup, dropoff, editing: "dropoff" }); go("/ride/options"); }} /> }
    : current?.endedAt ? { view: "ended", content: <Ended trip={current} onDone={() => { setSeen(current.id); setPlan({ pickup: current.dropoff.junction, dropoff: null, editing: "dropoff" }); }} onReturn={() => { setSeen(current.id); setPlan({ pickup: current.dropoff.junction, dropoff: current.pickup.junction, editing: "dropoff" }); go("/ride/options"); }} /> }
    : current ? { view: current.driver ? "underway" : "searching", content: <Underway trip={current} onCancel={() => setCancelling(true)} /> }
    : step === "search" ? { view: "search", full: true, content: <Search city={city} plan={plan} trips={trips ?? []} choose={choose} setEditing={(editing) => setPlan({ ...plan, editing })} /> }
    : step === "map" ? { view: "map", content: <ChooseOnMap {...map} plan={plan} choose={choose} /> }
    : step === "options" && plan.dropoff !== null ? null
    : { view: "home", content: <Home {...map} name={me.name} plan={plan} trips={trips ?? []} choose={choose} edit={edit} /> };
  return (
    <>
      {screen ? <Sheet scene={scene} label="Your ride" view={screen.view} full={"full" in screen}>{screen.content}</Sheet> : <Options scene={scene} city={city} plan={plan} pickup={plan.pickup} dropoff={plan.dropoff!} edit={edit} swap={() => setPlan({ pickup: plan.dropoff!, dropoff: plan.pickup, editing: "dropoff" })} />}
      <FollowButton scene={scene} active={!!riding?.driver && path === "/ride"} />
      {cancelling && riding && <CancelDialog trip={riding} onClose={() => setCancelling(false)} />}
      {screen?.view === "home" && <Legend />}
      {tour.running && screen?.view === "home" && <Tour stops={TOUR} onEnd={tour.end} />}
    </>
  );
}

/** The car, the way and the pins of the ride that is underway. */
function useRideOnMap(scene: CityScene, city: CityMap, riding: Trip | null, current: Trip | null, trip: Trip | null) {
  const driver = riding?.driver?.id ?? null;
  const pins = riding ? `${riding.pickup.junction},${riding.dropoff.junction}` : "";
  useEffect(() => {
    if (!riding) return;
    scene.setPins([{ junction: riding.pickup.junction, sort: "pickup", label: "Pickup" }, { junction: riding.dropoff.junction, sort: "dropoff", label: riding.dropoff.name }]);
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
}

/* ---------- choosing where to go ---------- */

type Known = { junction: number; name: string; icon: keyof typeof ICON };
const SORTS: Record<string, keyof typeof ICON> = { station: "trips", work: "city", market: "earn" };

/** Places from earlier rides first, then the well-known ones. */
function suggestions(city: CityMap, trips: Trip[], except: number[]): Known[] {
  const known = new Map<number, Known>();
  for (const trip of trips) if (trip.status === "COMPLETED" && known.size < 3) known.set(trip.dropoff.junction, { ...trip.dropoff, icon: "clock" });
  for (const name of ["Charminar", "Cyber Towers", "Golconda Fort", "Secunderabad Station", "Cable Bridge", "Birla Mandir"]) {
    const place = city.drawing.places.find((each) => each.name === name)!;
    if (!known.has(place.junction)) known.set(place.junction, { junction: place.junction, name, icon: "ride" });
  }
  return [...known.values()].filter((place) => !except.includes(place.junction));
}

function PlaceRow({ place, city, from, onChoose }: { place: Known; city: CityMap; from: number | null; onChoose: () => void }) {
  const away = from === null ? null : Math.hypot(city.x(place.junction) - city.x(from), city.y(place.junction) - city.y(from));
  return <button type="button" className="row" onClick={onChoose}><Icon path={ICON[place.icon]} /><span><b>{place.name}</b></span>{away !== null && <small>{kilometers(away)}</small>}</button>;
}

type OnMap = { city: CityMap; scene: CityScene; listen: Shared["listen"] };
type Choosing = { plan: Plan; choose: (end: End, junction: number) => void };

function usePinned(scene: CityScene, city: CityMap, pickup: number, dropoff: number | null) {
  useEffect(() => {
    scene.setPins([{ junction: pickup, sort: "pickup", label: "Pickup" }, ...(dropoff === null ? [] : [{ junction: dropoff, sort: "dropoff" as const, label: city.describe(dropoff) }])]);
    return () => scene.setPins([]);
  }, [scene, city, pickup, dropoff]);
}

function Home({ city, scene, listen, name, plan, trips, choose, edit }: OnMap & Choosing & { name: string; trips: Trip[]; edit: (end: End) => void }) {
  usePinned(scene, city, plan.pickup, null);
  useEffect(() => scene.fly({ x: scene.X(city.x(plan.pickup)), z: scene.Z(city.y(plan.pickup)), distance: 230, tilt: 0.82, turn: 0 }, 1.6), [scene, city, plan.pickup]);
  useEffect(() => listen(({ junction }) => choose("dropoff", junction)), [listen, choose]);
  return (
    <>
      <h1>Where to, {name.split(" ")[0]}?</h1>
      <button type="button" className="searchbox" onClick={() => edit("dropoff")}><Icon path={ICON.search} />Search a place in Hyderabad</button>
      <p className="here"><i />Pickup at <b>{city.describe(plan.pickup)}</b><button type="button" className="plain" onClick={() => edit("pickup")}>Change</button></p>
      <ul className="rows">{suggestions(city, trips, [plan.pickup]).slice(0, 4).map((place) => <li key={place.junction}><PlaceRow place={place} city={city} from={plan.pickup} onChoose={() => choose("dropoff", place.junction)} /></li>)}</ul>
    </>
  );
}

function Search({ city, plan, trips, choose, setEditing }: Choosing & { city: CityMap; trips: Trip[]; setEditing: (end: End) => void }) {
  const [text, setText] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const { editing } = plan;
  useEffect(() => { setText(""); field.current?.focus(); }, [editing]);
  const found = useMemo((): Known[] => {
    const wanted = text.trim().toLowerCase();
    if (!wanted) return suggestions(city, trips, [plan.pickup, plan.dropoff ?? -1]);
    const places = city.drawing.places.filter((place) => place.name.toLowerCase().includes(wanted)).map((place) => ({ junction: place.junction, name: place.name, icon: SORTS[place.sort] ?? "ride" }) as Known);
    const districts = city.drawing.districts.filter((district) => district.name.toLowerCase().includes(wanted) && !places.some((place) => place.name === district.name)).map((district) => ({ junction: city.nearestJunction(district.x, district.y), name: district.name, icon: "map" }) as Known);
    // What begins with the text is more likely than what only contains it.
    return [...places, ...districts].sort((a, b) => Number(b.name.toLowerCase().startsWith(wanted)) - Number(a.name.toLowerCase().startsWith(wanted)));
  }, [city, trips, text, plan]);
  const row = (end: End, label: string, value: number | null) => editing === end ? (
    <div className={`field ${end}`}>
      <label htmlFor="place">{label}</label>
      <input ref={field} id="place" value={text} autoComplete="off" autoCorrect="off" enterKeyHint="search" placeholder={end === "pickup" ? "Where should we pick you up?" : "Where do you want to go?"} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => event.key === "Enter" && found[0] && choose(end, found[0].junction)} />
      {text && <button type="button" className="clear" aria-label="Clear" onClick={() => { setText(""); field.current?.focus(); }}>&times;</button>}
    </div>
  ) : <button type="button" className={`field ${end}`} onClick={() => setEditing(end)}><span>{label}</span>{value === null ? "Choose a place" : city.describe(value)}</button>;
  return (
    <>
      <StepHead title={editing === "pickup" ? "Pickup" : "Destination"} onBack={() => back("/ride")} />
      <div className="places">{row("pickup", "From", plan.pickup)}{row("dropoff", "To", plan.dropoff)}</div>
      <ul className="rows" aria-label="Places">
        <li><button type="button" className="row strong" onClick={() => go("/ride/map", true)}><Icon path={ICON.map} /><span><b>Choose on the map</b></span><Icon path={ICON.go} /></button></li>
        {found.map((place) => <li key={place.junction + place.name}><PlaceRow place={place} city={city} from={editing === "dropoff" ? plan.pickup : null} onChoose={() => choose(editing, place.junction)} /></li>)}
      </ul>
      {found.length === 0 && <p className="soft">We don't know "{text}". Try an area such as Banjara Hills, or choose it on the map.</p>}
    </>
  );
}

function ChooseOnMap({ city, scene, listen, plan, choose }: OnMap & Choosing) {
  const { editing } = plan;
  const [spot, setSpot] = useState(editing === "pickup" ? plan.pickup : plan.dropoff);
  useEffect(() => listen(({ junction }) => { buzz(10); setSpot(junction); }), [listen]);
  useEffect(() => {
    scene.setPins(spot === null ? [] : [{ junction: spot, sort: editing, label: city.describe(spot) }]);
    return () => scene.setPins([]);
  }, [scene, city, spot, editing]);
  useEffect(() => scene.fly({ x: scene.X(city.x(plan.pickup)), z: scene.Z(city.y(plan.pickup)), distance: 330, tilt: 0.55, turn: 0 }, 1.8), [scene, city, plan.pickup]);
  return (
    <>
      <StepHead title={editing === "pickup" ? "Pickup" : "Destination"} onBack={() => back("/ride")} />
      <p role="status">{spot === null ? "Press the place on the map. You can move and zoom it as you like." : <>You chose <b>{city.describe(spot)}</b>. Press elsewhere to change it.</>}</p>
      <button type="button" className="button wide" disabled={spot === null} onClick={() => choose(editing, spot!)}>{editing === "pickup" ? "Pick me up here" : "Go here"}</button>
    </>
  );
}

/* ---------- choosing a car ---------- */

function Options({ scene, city, plan, pickup, dropoff, edit, swap }: { scene: CityScene; city: CityMap; plan: Plan; pickup: number; dropoff: number; edit: (end: End) => void; swap: () => void }) {
  const [quotes, setQuotes] = useState<Quotes | null>(null);
  const [chosen, setChosen] = useState<Quote["kind"]>("AUTO");
  const [problem, setProblem] = useState("");
  const [round, setRound] = useState(0);
  usePinned(scene, city, pickup, dropoff);
  useEffect(() => scene.frameJunctions([pickup, dropoff]), [scene, pickup, dropoff]);
  // A new price for every new way, and again before the old one expires.
  useEffect(() => {
    setProblem("");
    let current = true;
    call<Quotes>("POST", "/quotes", { pickup, dropoff }).then(
      (found) => { if (current) { setQuotes(found); scene.setRoute(found.route); } },
      (error: Error) => { if (current) { setQuotes(null); setProblem(error.message); } },
    );
    const timer = setTimeout(() => setRound((r) => r + 1), 100_000);
    return () => { current = false; clearTimeout(timer); };
  }, [scene, pickup, dropoff, round]);
  useEffect(() => { setQuotes(null); return () => scene.setRoute(null); }, [scene, pickup, dropoff]);

  const quote = quotes?.choices.find((choice) => choice.kind === chosen);
  const book = async () => {
    try {
      await call("POST", "/trips", { quote: quote!.id });
    } catch (error) {
      setRound(round + 1);
      throw error;
    }
    // The live connection usually brings the ride at once. If it is just reconnecting, we wait for it.
    for (let i = 0; i < 40 && (!live.view.trip || live.view.trip.endedAt); i++) await new Promise((done) => setTimeout(done, 100));
    go("/ride", true);
  };
  return (
    <Sheet scene={scene} label="Choose a car" view="options" footer={quote && <Slide onDone={book}>Slide to book for <Roll text={rupees(quote.farePaise)} /></Slide>}>
      <StepHead title="Choose your ride" onBack={() => back("/ride")} />
      <div className="route">
        <button type="button" className="field pickup" onClick={() => edit("pickup")}><span>From</span>{city.describe(plan.pickup)}</button>
        <button type="button" className="field dropoff" onClick={() => edit("dropoff")}><span>To</span>{city.describe(dropoff)}</button>
        <button type="button" className="swap" aria-label="Swap the two places" onClick={swap}><Icon path={ICON.swap} /></button>
      </div>
      {problem ? <div><p className="wrong" role="alert">{problem}</p><Button className="button quiet" onPress={() => setRound(round + 1)}>Try again</Button></div> : !quote ? <div className="choices waiting" role="status"><span className="hidden">Looking for the best way</span><i /><i /></div> : (
        <>
          <div className="choices" role="radiogroup" aria-label="Kind of car">
            {quotes!.choices.map((choice) => (
              <button key={choice.kind} role="radio" aria-checked={choice.kind === chosen} onClick={() => setChosen(choice.kind)}>
                <Vehicle kind={choice.kind} moving={choice.kind === chosen} />
                <b>{choice.kind === "AUTO" ? "Auto" : "Cab"}</b><strong>{rupees(choice.farePaise)}</strong>
                <small>{choice.pickupSeconds === null ? "None nearby" : `${minutes(choice.pickupSeconds)} away`}</small>
              </button>
            ))}
          </div>
          <p className="soft">{kilometers(quote.meters)}, about {minutes(quote.seconds)}. The price won't change.{quote.surge > 1 && <b className="surged"> It is {quote.surge} times the usual one, because many people want a car here.</b>}</p>
        </>
      )}
    </Sheet>
  );
}

/* ---------- riding ---------- */

const STEPS = ["Booked", "Driver coming", "At pickup", "On the way"];

function Underway({ trip, onCancel }: { trip: Trip; onCancel: () => void }) {
  const progress = useProgress(`${trip.id}${trip.status}`, trip.etaSeconds);
  const riding = trip.status === "RIDING";
  const step = !trip.driver ? 0 : trip.status === "ASSIGNED" ? 1 : trip.status === "ARRIVED" ? 2 : 3;
  return (
    <>
      <ol className="steps" aria-label="Progress">{STEPS.map((name, i) => <li key={name} className={i < step ? "done" : i === step ? "now" : ""} aria-current={i === step ? "step" : undefined}>{name}</li>)}</ol>
      {!trip.driver ? (
        <>
          <h1 role="status">Finding your driver</h1>
          <div className="seeking" aria-hidden="true"><i /></div>
          <p>We are asking whoever can reach {trip.pickup.name} fastest. This takes a few seconds.</p>
        </>
      ) : (
        <>
          <div><p className="soft" role="status">{riding ? `You reach ${trip.dropoff.name} in` : trip.status === "ARRIVED" ? `${trip.driver.name} waits at ${trip.pickup.name}` : `${trip.driver.name} picks you up in`}</p>
            <h1 className="eta">{trip.status === "ARRIVED" ? "Hop in" : trip.etaSeconds === null ? "A few minutes" : <Roll text={minutes(trip.etaSeconds)} />}</h1></div>
          <Journey share={trip.status === "ARRIVED" ? 1 : progress} from={riding ? trip.pickup.name : trip.driver.name} to={riding ? trip.dropoff.name : trip.pickup.name}><Vehicle kind={trip.driver.kind} moving={trip.status !== "ARRIVED"} /></Journey>
          <DriverCard trip={trip} />
        </>
      )}
      <p className="total"><span className="soft">{trip.kind === "AUTO" ? "Auto" : "Cab"} to {trip.dropoff.name}</span><b>{rupees(trip.farePaise)}</b></p>
      {!riding && <button type="button" className="button quiet wide" onClick={onCancel}>Cancel ride</button>}
    </>
  );
}

/** Stays open while a driver is found or arrives, so that nobody presses into the void. */
function CancelDialog({ trip, onClose }: { trip: Trip; onClose: () => void }) {
  const tooLate = trip.status === "RIDING";
  return (
    <Dialog title={tooLate ? "You are already on the way" : "Cancel this ride?"} onClose={onClose}>
      <p>{tooLate ? "A ride can only be cancelled before it begins." : <>{trip.driver ? `${trip.driver.name} is already on the way to you.` : "We are still looking for a driver."} It costs you nothing.</>}</p>
      <div className="answer"><button type="button" className="button" onClick={onClose}>{tooLate ? "All right" : "Keep it"}</button>{!tooLate && <Button className="button quiet" onPress={async () => { await call("POST", `/trips/${trip.id}/cancellation`); onClose(); }}>Yes, cancel</Button>}</div>
    </Dialog>
  );
}

const DriverCard = ({ trip }: { trip: Trip }) => trip.driver && <div className="driver-card"><span className="face" aria-hidden="true">{trip.driver.name[0]}</span><span><b>{trip.driver.name}</b><small>★ {trip.driver.rating.toFixed(1)}</small></span><span className="plate">{trip.driver.plate}</span></div>;

export function Receipt({ trip }: { trip: Trip }) {
  const { base, distance, time, surge } = trip.fare;
  return (
    <dl className="receipt">
      <div><dt>Base fare</dt><dd>{rupees(base)}</dd></div>
      <div><dt>{kilometers(trip.meters)}</dt><dd>{rupees(distance)}</dd></div>
      <div><dt>{minutes(trip.seconds)}</dt><dd>{rupees(time)}</dd></div>
      {Math.abs(surge) >= 100 && <div><dt>Many people wanted a car ({trip.surge}×)</dt><dd>{rupees(surge)}</dd></div>}
      <div className="sum"><dt>Total</dt><dd>{rupees(trip.farePaise)}</dd></div>
    </dl>
  );
}

function Stars({ trip, onRated }: { trip: Trip; onRated?: (stars: number) => void }) {
  const [hover, setHover] = useState(0);
  const [given, setGiven] = useState(trip.stars);
  const stars = trip.stars ?? given;
  return (
    <fieldset className="stars" onPointerLeave={() => setHover(0)}>
      <legend>{stars ? `You gave ${trip.driver!.name} ${stars} of 5 stars` : `How was the ride with ${trip.driver!.name}?`}</legend>
      {[1, 2, 3, 4, 5].map((star) => (
        <button key={star} type="button" disabled={stars !== null} className={star <= (stars ?? hover) ? "on" : ""} style={{ transitionDelay: `${star * 35}ms` }} aria-label={`${star} of 5 stars`} onPointerEnter={(event) => event.pointerType === "mouse" && setHover(star)}
          onClick={() => { buzz(15); setGiven(star); call("PUT", `/trips/${trip.id}/rating`, { stars: star }).then(() => onRated?.(star), (error: Error) => { setGiven(null); say(error.message); }); }}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2 3 6.7 7.3.8-5.4 5 1.5 7.2L12 18l-6.4 3.7 1.5-7.2-5.4-5L9 8.7z" /></svg>
        </button>
      ))}
    </fieldset>
  );
}

function Ended({ trip, onDone, onReturn }: { trip: Trip; onDone: () => void; onReturn: () => void }) {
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
      <div><p className="soft">You have arrived at {trip.dropoff.name}</p><p className="price"><Roll text={rupees(trip.farePaise)} /></p></div>
      <Stars trip={trip} />
      <details><summary>Receipt</summary><Receipt trip={trip} /><p className="soft">This is a demonstration, so nobody charges you.</p></details>
      <div className="answer"><Button className="button quiet" onPress={onReturn}>Ride back</Button><Button onPress={onDone}>Done</Button></div>
    </>
  );
}

/* ---------- earlier rides ---------- */

const outcome = (trip: Trip) => trip.status === "COMPLETED" ? rupees(trip.farePaise) : trip.status === "CANCELLED" ? "Cancelled" : "Not taken";

function Trips({ trips }: { trips: Trip[] | null }) {
  return (
    <>
      <h1>Trips</h1>
      {!trips && <p className="soft" role="status">Loading your trips</p>}
      {trips?.length === 0 && <><p>You haven't ridden yet. Your trips and receipts will be here.</p><button type="button" className="button wide" onClick={() => go("/ride")}>Plan your first ride</button></>}
      <ul className="rows">{trips?.map((ride) => (
        <li key={ride.id}><button type="button" className="row" onClick={() => go(`/trips/${ride.id}`)}><Vehicle kind={ride.kind} /><span><b>{ride.dropoff.name}</b><small>{ago(ride.requestedAt)}</small></span><span className="right"><b>{outcome(ride)}</b>{ride.stars && <small aria-label={`${ride.stars} of 5 stars`}>{"★".repeat(ride.stars)}</small>}</span></button></li>
      ))}</ul>
    </>
  );
}

function TripDetail({ trip, loaded, scene, again }: { trip: Trip | undefined; loaded: boolean; scene: CityScene; again: (pickup: number, dropoff: number) => void }) {
  useEffect(() => {
    if (!trip) return;
    scene.setPins([{ junction: trip.pickup.junction, sort: "pickup", label: trip.pickup.name }, { junction: trip.dropoff.junction, sort: "dropoff", label: trip.dropoff.name }]);
    scene.frameJunctions([trip.pickup.junction, trip.dropoff.junction]);
    return () => scene.setPins([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, trip?.id]);
  const head = <StepHead title="Trip" onBack={() => back("/trips")} />;
  if (!trip) return <>{head}<p>{loaded ? "This trip doesn't exist." : "One moment"}</p></>;
  return (
    <>
      {head}
      <p className="soft">{clock.format(new Date(trip.requestedAt))}, {trip.kind === "AUTO" ? "auto" : "cab"}</p>
      <dl className="way"><div className="pickup"><dt>From</dt><dd>{trip.pickup.name}</dd></div><div className="dropoff"><dt>To</dt><dd>{trip.dropoff.name}</dd></div></dl>
      {trip.status === "COMPLETED" ? <><DriverCard trip={trip} /><Stars trip={trip} /><Receipt trip={trip} /></> : <p><b>{outcome(trip)}</b>. It cost you nothing.</p>}
      <button type="button" className="button wide" onClick={() => again(trip.pickup.junction, trip.dropoff.junction)}>Book it again</button>
    </>
  );
}

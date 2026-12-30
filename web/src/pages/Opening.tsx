import qrcode from "qrcode-generator";
import { useEffect, useMemo, useRef, useState } from "react";
import { call, type Lab, type Me, type Role } from "../api";
import type { CityScene, Shot } from "../city/scene";
import { useLive } from "../live";
import { Button, Dialog, Form, Link, type FieldProps } from "../ui/kit";
import { Roll, Vehicle } from "../ui/motion";
import { Icon, ICON, Mark } from "../ui/Shell";

const email: FieldProps = { name: "email", label: "Email", type: "email", autoComplete: "email" };
const ENTRANCES: { role: Role; action: string; text: string; icon: keyof typeof ICON }[] = [
  { role: "RIDER", action: "Get a ride", text: "See the price, then watch your car come", icon: "ride" },
  { role: "DRIVER", action: "Drive", text: "Answer requests and earn your first rupees", icon: "drive" },
  { role: "CONTROLLER", action: "Run the city", text: "Bring rain, close a bridge, crash a server", icon: "city" },
];

/** Each part of the page has its own view of the city. Scrolling flies from one to the next. */
const VIEWS: ((scene: CityScene) => [Shot, number])[] = [
  (scene) => [scene.shotOf("Charminar", 62, 1.12, 0.5), 0.05],
  (scene) => [scene.shotOf("Cyber Towers", 105, 1.08, -0.7), 0.035],
  (scene) => [scene.shotOf("Birla Mandir", 135, 0.98, 0.35), 0.03],
  (scene) => [scene.shotOf("Golconda Fort", 88, 1.06, 2.4), 0.05],
  (scene) => [scene.shotOf("Cable Bridge", 66, 1.14, 0.25), 0.05],
];

export function Opening({ scene, lab, onEnter }: { scene: CityScene; lab: Lab | null; onEnter: (me: Me) => void }) {
  const { cars } = useLive();
  const [dialog, setDialog] = useState<"sign-in" | "RIDER" | "DRIVER" | null>(null);
  const [part, setPart] = useState(0);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.title = "Teevra";
    scene.setFree(false);
    scene.showLayers({ surge: false, zones: false });
    scene.setPins([]);
    scene.setRoute(null);
    return () => { scene.setFree(true); scene.setPadding(0, 0); };
  }, [scene]);
  useEffect(() => {
    const [shot, drift] = VIEWS[part](scene);
    // The first flight starts high above the city and takes its time.
    scene.fly(shot, part === 0 && scrollY < 5 ? 0.95 : 1.5, drift);
    const phone = innerWidth < 760;
    scene.setPadding(phone ? 0 : innerWidth * 0.36, phone ? innerHeight * (part === 0 ? 0.5 : 0.44) : 0);
  }, [scene, part]);
  useEffect(() => {
    const observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
      if (entry.isIntersecting) setPart(Number((entry.target as HTMLElement).dataset.part));
    }), { rootMargin: "-50% 0px -50% 0px" });
    page.current!.querySelectorAll("[data-part]").forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  // In the demo, one press is enough. Elsewhere, people have accounts of their own.
  const enter = (role: Role) => {
    const guest = lab?.accounts.find((account) => account.role === role);
    if (guest) return call<Me>("POST", "/session", { email: guest.email, password: guest.password }).then(onEnter);
    setDialog(role === "CONTROLLER" ? "sign-in" : role);
  };
  const shown = (i: number) => (part === i ? "shown" : "");
  return (
    <div className="opening" ref={page}>
      <header className="top"><Mark /><nav><a href="#why">Why Teevra?</a><Link href="/handbook">Guide</Link><button className="plain" onClick={() => setDialog("sign-in")}>Sign in</button></nav></header>

      <section data-part={0} className={`hero ${shown(0)}`}>
        <h1><span className="name" aria-label="Teevra">{[..."Teevra"].map((letter, i) => <span key={i} aria-hidden="true" style={{ animationDelay: `${350 + i * 70}ms` }}>{letter}</span>)}</span><span className="line">Hyderabad, at your speed</span></h1>
        <p className="lead">{cars > 0 ? <><b><Roll text={cars.toLocaleString("en-IN")} /></b> cabs and autos are out there right now.</> : "The cabs and autos are starting their engines."} Ride in one, drive one, or run them all.</p>
        <div className="entrances">
          {ENTRANCES.map(({ role, action, text, icon }) => <Button key={role} className="entrance" onPress={() => enter(role)}><Icon path={ICON[icon]} /><span><b>{action}</b><small>{text}</small></span></Button>)}
        </div>
      </section>

      <section data-part={1} id="why" className={shown(1)}>
        <h2>Why Teevra, when there are Uber and Ola?</h2>
        <p>They move real people, and Teevra doesn't compete with them. It was built to solve the hard problem in their engine room, and to let you watch the solution at work:</p>
        <p className="question">Thousands of cars move at once. Who should pick up whom, so that everybody together waits as little as possible?</p>
        <p>The landmarks and main roads are Hyderabad's. The drivers and passengers are simulated. The system that runs them is real, and written from scratch.</p>
      </section>

      <section data-part={2} className={shown(2)}>
        <h2>The nearest car isn't always the right one</h2>
        <p>If you take the only car that is close to somebody else, they wait far longer than you save. Teevra looks at everybody at once, every second.</p>
        <Matching />
      </section>

      <section data-part={3} className={shown(3)}>
        <h2>Built like a fort</h2>
        <p>Three servers share the city. If one crashes, the others take over its streets within seconds, and every ride goes on. The database makes sure that no driver is ever promised twice.</p>
        <p>You don't have to believe it. In the control room, you can crash a server yourself and watch.</p>
      </section>

      <section data-part={4} className={`last ${shown(4)}`}>
        <h2>Your city is waiting</h2>
        <div className="entrances">
          {ENTRANCES.map(({ role, action, text, icon }) => <Button key={role} className="entrance" onPress={() => enter(role)}><Icon path={ICON[icon]} /><span><b>{action}</b><small>{text}</small></span></Button>)}
        </div>
        {lab?.phoneUrl && <Phone url={lab.phoneUrl} />}
        <p className="maker">Designed and built by Battula Eshwar Akhilesh Chowdary</p>
      </section>

      {dialog && (
        <Dialog title={dialog === "sign-in" ? "Sign in" : dialog === "RIDER" ? "Get your first ride" : "Become a driver"} onClose={() => setDialog(null)}>
          {dialog === "sign-in" ? (
            <>
              <Form key="in" action="Sign in" fields={[{ ...email, autoFocus: true }, { name: "password", label: "Password", type: "password", autoComplete: "current-password" }]} onSubmit={async (values) => onEnter(await call<Me>("POST", "/session", values))} />
              <p className="below">New here? <button className="plain" onClick={() => setDialog("RIDER")}>Ride</button> or <button className="plain" onClick={() => setDialog("DRIVER")}>drive</button></p>
            </>
          ) : (
            <>
              <Form key={dialog} action="Create account" fields={[{ name: "name", label: "Name", autoComplete: "name", autoFocus: true }, email, { name: "password", label: "Password, at least 8 characters", type: "password", autoComplete: "new-password" }]} onSubmit={async (values) => onEnter(await call<Me>("POST", "/accounts", { ...values, role: dialog }))} />
              <p className="below">Already have an account? <button className="plain" onClick={() => setDialog("sign-in")}>Sign in</button></p>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}

/** Two passengers and two cars. The lines change sides, and the waiting gets shorter. */
function Matching() {
  const [fair, setFair] = useState(false);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return setFair(true);
    const timer = setInterval(() => setFair((now) => !now), 3600);
    return () => clearInterval(timer);
  }, []);
  const total = fair ? 11 : 16;
  return (
    <figure className={`matching ${fair ? "fair" : ""}`}>
      <svg viewBox="0 0 420 170" role="img" aria-label="Two passengers and two cars. Giving each passenger the nearest car means 16 minutes of waiting, choosing for both at once means 11 minutes.">
        <path className="one" d={fair ? "M150 50L48 104" : "M150 50L232 108"} /><path className="two" d={fair ? "M310 50L232 108" : "M310 50L48 104"} />
        <circle className="person a" cx={150} cy={44} r={13} /><circle className="person b" cx={310} cy={44} r={13} />
        <text x={150} y={20}>Asha</text><text x={310} y={20}>Imran</text>
        <text className="time" x={fair ? 78 : 208} y={fair ? 68 : 74}>{fair ? "6 min" : "4 min"}</text><text className="time" x={fair ? 292 : 262} y={fair ? 94 : 92}>{fair ? "5 min" : "12 min"}</text>
        <svg x={12} y={96} width={76} height={54} viewBox="0 0 82 54"><Vehicle kind="AUTO" /></svg><svg x={196} y={100} width={76} height={54} viewBox="0 0 82 54"><Vehicle kind="AUTO" /></svg>
      </svg>
      <figcaption><span>{fair ? "Choosing for both at once" : "Nearest car first"}</span><b><Roll text={String(total)} /> min of waiting</b></figcaption>
    </figure>
  );
}

function Phone({ url }: { url: string }) {
  const cells = useMemo(() => {
    const code = qrcode(0, "M");
    code.addData(url);
    code.make();
    const count = code.getModuleCount();
    let path = "";
    for (let row = 0; row < count; row++) for (let column = 0; column < count; column++) if (code.isDark(row, column)) path += `M${column} ${row}h1v1h-1z`;
    return { count, path };
  }, [url]);
  return (
    <div className="phone">
      <svg viewBox={`-3 -3 ${cells.count + 6} ${cells.count + 6}`} role="img" aria-label={`Code for ${url}`}><path d={`M-3 -3h${cells.count + 6}v${cells.count + 6}h-${cells.count + 6}z`} fill="#fff" /><path d={cells.path} fill="#080c24" shapeRendering="crispEdges" /></svg>
      <p><b>Try it on your phone</b><br />Scan this with a phone in the same Wi-Fi, or open {url}</p>
    </div>
  );
}

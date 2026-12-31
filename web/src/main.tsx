import "@fontsource-variable/saira/wdth.css";
import "@fontsource-variable/saira/wdth-italic.css";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { call, Refusal, type Lab, type Me, type Role } from "./api";
import { CityMap, type Drawing } from "./city/map";
import type { CityScene, Picked } from "./city/scene";
import { live, useLive } from "./live";
import { Auth } from "./pages/Auth";
import { ControlRoom } from "./pages/ControlRoom";
import { DriverApp } from "./pages/DriverApp";
import { Handbook } from "./pages/Handbook";
import { Opening } from "./pages/Opening";
import { RiderApp } from "./pages/RiderApp";
import { go, usePath } from "./router";
import "./style.css";
import { CityView } from "./ui/CityView";
import { prepareInstall } from "./ui/install";
import { Notes } from "./ui/kit";
import { Mark, Tabs } from "./ui/Shell";

const HOME: Record<Role, string> = { RIDER: "/ride", DRIVER: "/drive", CONTROLLER: "/control" };
const PAGES: Record<Role, RegExp> = { RIDER: /^\/(ride(\/(search|map|options))?|trips(\/[\w-]+)?|account)$/, DRIVER: /^\/(drive|earnings|account)$/, CONTROLLER: /^\/(control|account)$/ };

function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => { const timer = setTimeout(() => setSlow(true), 3500); return () => clearTimeout(timer); }, []);
  // index.html shows the same, until this program has arrived.
  return <div className="loading" role="status"><Mark /><p><b>Getting Hyderabad ready…</b><br />{slow ? "The server is waking up. The first visit can take a minute or two." : "This only takes a moment."}</p><i /></div>;
}

function App() {
  const path = usePath();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [city, setCity] = useState<CityMap | null>(null);
  const [scene, setScene] = useState<CityScene | null>(null);
  const [suggested, setSuggested] = useState<Role | null>(null);
  const [lab, setLab] = useState<Lab | null>(null);
  const [onPick, setOnPick] = useState<{ pick: (picked: Picked) => void }>({ pick: () => {} });

  useEffect(() => {
    const load = () => call<Drawing>("GET", "/city").then((drawing) => setCity(new CityMap(drawing)), () => setTimeout(load, 1500));
    load();
  }, []);
  // Asked again after each interruption: the server may have been restarted and know nobody any more.
  const { online } = useLive();
  useEffect(() => {
    call<Me>("GET", "/session").then(setMe, (problem) => setMe((now) => (problem instanceof Refusal && problem.status === 401 ? null : now ?? null)));
    // Only the demo has a laboratory. Elsewhere this answers "not found".
    call<Lab>("GET", "/lab").then(setLab, () => {});
  }, [online]);
  // The live connection belongs to whoever is signed in, so it starts again with every change.
  useEffect(() => { if (me !== undefined) live.restart(); }, [me?.id, me === undefined]);

  const enter = useCallback((user: Me) => { scrollTo({ top: 0, behavior: "instant" }); setMe(user); go(HOME[user.role], true); }, []);
  const leave = useCallback(async (as?: Role) => { await call("DELETE", "/session"); setSuggested(as ?? null); setMe(null); go(as ? "/sign-in" : "/", true); }, []);
  const listen = useCallback((pick: (picked: Picked) => void) => { setOnPick({ pick }); return () => setOnPick({ pick: () => {} }); }, []);

  const handbook = path === "/handbook";
  // Whoever opens a page that needs an account is asked to sign in, not sent to the start.
  const right = me ? (PAGES[me.role].test(path) ? path : HOME[me.role]) : ["/", "/sign-in", "/register"].includes(path) ? path : "/sign-in";
  useEffect(() => { if (me !== undefined && !handbook && right !== path) go(right, true); }, [me, handbook, right, path]);

  if (me === undefined || !city) return <Loading />;
  if (handbook) return <Handbook me={me} />;
  const shared = { path: right, city, listen, leave, lab, setMe };
  return (
    <>
      {!scene && <Loading />}
      <CityView city={city} onReady={setScene} onPick={onPick.pick} />
      {scene && !me && (right === "/" ? <Opening scene={scene} lab={lab} /> : <Auth scene={scene} path={right} lab={lab} suggested={suggested} onEnter={enter} />)}
      {scene && me && (
        <>
          <Tabs me={me} path={path} />
          {me.role === "RIDER" ? <RiderApp me={me} {...shared} scene={scene} /> : me.role === "DRIVER" ? <DriverApp me={me} {...shared} scene={scene} /> : <ControlRoom me={me} {...shared} scene={scene} setLab={setLab} />}
        </>
      )}
    </>
  );
}

prepareInstall();
createRoot(document.getElementById("root")!).render(<><App /><Notes /></>);

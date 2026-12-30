import "@fontsource-variable/saira/wdth.css";
import "@fontsource-variable/saira/wdth-italic.css";
import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { call, type Lab, type Me, type Role } from "./api";
import { CityMap, type Drawing } from "./city/map";
import type { CityScene, Picked } from "./city/scene";
import { live } from "./live";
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
import { Tabs } from "./ui/Shell";

const HOME: Record<Role, string> = { RIDER: "/ride", DRIVER: "/drive", CONTROLLER: "/control" };
const ALLOWED: Record<Role, string[]> = { RIDER: ["/ride", "/trips", "/account"], DRIVER: ["/drive", "/account"], CONTROLLER: ["/control", "/account"] };

function App() {
  const path = usePath();
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [city, setCity] = useState<CityMap | null>(null);
  const [scene, setScene] = useState<CityScene | null>(null);
  const [lab, setLab] = useState<Lab | null>(null);
  const [onPick, setOnPick] = useState<{ pick: (picked: Picked) => void }>({ pick: () => {} });

  useEffect(() => {
    call<Me>("GET", "/session").then(setMe, () => setMe(null));
    call<Drawing>("GET", "/city").then((drawing) => setCity(new CityMap(drawing)));
    // Only the demo has a laboratory. Elsewhere this answers "not found".
    call<Lab>("GET", "/lab").then(setLab, () => {});
  }, []);
  // The live connection belongs to whoever is signed in, so it starts again with every change.
  useEffect(() => { if (me !== undefined) live.restart(); }, [me?.id, me === undefined]);

  const enter = useCallback((user: Me) => { scrollTo({ top: 0, behavior: "instant" }); setMe(user); go(HOME[user.role]); }, []);
  const leave = useCallback(async () => { await call("DELETE", "/session"); setMe(null); go("/", true); }, []);
  const listen = useCallback((pick: (picked: Picked) => void) => { setOnPick({ pick }); return () => setOnPick({ pick: () => {} }); }, []);

  const handbook = path === "/handbook";
  const allowed = me ? ALLOWED[me.role].includes(path) : path === "/";
  useEffect(() => {
    if (me !== undefined && !handbook && !allowed) go(me ? HOME[me.role] : "/", true);
  }, [me, handbook, allowed]);

  if (me === undefined || !city) return null;
  if (handbook) return <Handbook me={me} />;
  const shared = { path, city, listen, leave };
  return (
    <>
      <CityView city={city} onReady={setScene} onPick={onPick.pick} />
      {scene && !me && <Opening scene={scene} lab={lab} onEnter={enter} />}
      {scene && me && (
        <>
          <Tabs me={me} path={path} />
          {me.role === "RIDER" ? <RiderApp me={me} {...shared} scene={scene} /> : me.role === "DRIVER" ? <DriverApp me={me} {...shared} scene={scene} /> : <ControlRoom me={me} {...shared} scene={scene} lab={lab} setLab={setLab} />}
        </>
      )}
    </>
  );
}

prepareInstall();
createRoot(document.getElementById("root")!).render(<><App /><Notes /></>);

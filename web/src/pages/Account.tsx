import { useState } from "react";
import { call, type Lab, type Me, type Role } from "../api";
import { useInstall } from "../ui/install";
import { Button, Form, say } from "../ui/kit";
import { Icon, ICON } from "../ui/Shell";
import { demo } from "./Opening";

const ROLES: Record<Role, { name: string; icon: keyof typeof ICON }> = { RIDER: { name: "Passenger", icon: "ride" }, DRIVER: { name: "Driver", icon: "drive" }, CONTROLLER: { name: "Control room", icon: "city" } };

export type AccountProps = { me: Me; lab: Lab | null; setMe: (me: Me) => void; enter: (me: Me) => void; leave: () => Promise<void> };

export function Account({ me, lab, setMe, enter, leave, tour }: AccountProps & { tour: () => void }) {
  const install = useInstall();
  const [renaming, setRenaming] = useState(false);
  return (
    <>
      <div className="person-card"><span className="face large" aria-hidden="true">{me.name[0].toUpperCase()}</span><div><h1>{me.name}</h1><p className="soft">{ROLES[me.role].name}, {me.email}</p></div></div>
      {renaming ? (
        <Form action="Save name" fields={[{ name: "name", label: "Your name", defaultValue: me.name, autoComplete: "name", autoFocus: true }]} onSubmit={async (values) => { setMe(await call<Me>("PUT", "/session", values)); setRenaming(false); say("Your name is changed"); }} />
      ) : (
        <ul className="rows">
          <li><button className="row" onClick={() => setRenaming(true)}><Icon path={ICON.you} /><span><b>Change your name</b></span><Icon path={ICON.go} /></button></li>
          <li><button className="row" onClick={tour}><Icon path={ICON.guide} /><span><b>Show me around</b></span><Icon path={ICON.go} /></button></li>
          {install && <li><Button className="row" onPress={install}><Icon path={ICON.map} /><span><b>Install Teevra on this device</b></span><Icon path={ICON.go} /></Button></li>}
        </ul>
      )}
      {lab && (
        <>
          <h2>See the other sides</h2>
          <p className="soft">In this demo, you can change places at any time. Rides that are underway go on.</p>
          <ul className="rows">{(Object.keys(ROLES) as Role[]).filter((role) => role !== me.role).map((role) => <li key={role}><Button className="row" onPress={async () => enter(await demo(lab, role))}><Icon path={ICON[ROLES[role].icon]} /><span><b>{ROLES[role].name}</b><small>as {lab.accounts.find((guest) => guest.role === role)!.name}</small></span><Icon path={ICON.go} /></Button></li>)}</ul>
        </>
      )}
      <Button className="button quiet wide" onPress={leave}>Sign out</Button>
    </>
  );
}

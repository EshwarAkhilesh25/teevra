import type { Me } from "../api";
import { Button } from "../ui/kit";
import { useInstall } from "../ui/install";

const ROLES = { RIDER: "Passenger", DRIVER: "Driver", CONTROLLER: "Control room" };

export function Account({ me, leave, tour }: { me: Me; leave: () => Promise<void>; tour: () => void }) {
  const install = useInstall();
  return (
    <>
      <div className="person-card"><span className="face large" aria-hidden="true">{me.name[0]}</span><div><h1>{me.name}</h1><p className="soft">{ROLES[me.role]}, {me.email}</p></div></div>
      <div className="stack">
        {install && <Button onPress={install}>Install Teevra on this device</Button>}
        <Button className="button quiet" onPress={tour}>Show me around</Button>
        <Button className="button quiet" onPress={leave}>Sign out</Button>
      </div>
    </>
  );
}

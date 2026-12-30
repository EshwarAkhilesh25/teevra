import { useEffect, useState } from "react";
import { call, type Lab, type Me } from "../api";
import type { CityScene } from "../city/scene";
import { back } from "../router";
import { Button, Form, Link, type FieldProps } from "../ui/kit";
import { Vehicle } from "../ui/motion";
import { StepHead } from "../ui/Shell";
import { demo } from "./Opening";

const email: FieldProps = { name: "email", label: "Email", type: "email", inputMode: "email", autoComplete: "email", autoCapitalize: "none", spellCheck: false, enterKeyHint: "next" };
const PEOPLE = { RIDER: "Passenger", DRIVER: "Driver", CONTROLLER: "Control room" };

/** Signing in and creating an account. On a phone, these pages use the whole screen. */
export function Auth({ scene, path, lab, onEnter }: { scene: CityScene; path: string; lab: Lab | null; onEnter: (me: Me) => void }) {
  const joining = path === "/register";
  const [role, setRole] = useState<"RIDER" | "DRIVER">("RIDER");
  useEffect(() => { document.title = joining ? "Create your account - Teevra" : "Sign in - Teevra"; }, [joining]);
  useEffect(() => {
    scene.showLayers({ surge: false, zones: false });
    scene.setFree(false);
    scene.fly(scene.shotOf("Charminar", 95, 1.08, 0.5), 1.2, 0.05);
    scene.setPadding(innerWidth < 760 ? 0 : 460, 0);
    return () => { scene.setFree(true); scene.setPadding(0, 0); };
  }, [scene]);
  return (
    <main className="auth" key={path}>
      <StepHead title={joining ? "Create your account" : "Welcome back"} onBack={() => back("/")} />
      {joining ? (
        <>
          <Form action="Create account" busyText="Creating your account" onSubmit={async (values) => onEnter(await call<Me>("POST", "/accounts", { ...values, role }))}
            fields={[{ name: "name", label: "Your name", autoComplete: "name", autoCapitalize: "words", enterKeyHint: "next" }, email, { name: "password", label: "Password", type: "password", autoComplete: "new-password", hint: "At least 8 characters", enterKeyHint: "go" }]}>
            <fieldset className="choices people"><legend className="hidden">What do you want to do?</legend>
              {(["RIDER", "DRIVER"] as const).map((each) => (
                <label key={each}><input type="radio" name="kind" value={each} checked={role === each} onChange={() => setRole(each)} /><Vehicle kind={each === "RIDER" ? "CAB" : "AUTO"} moving={role === each} /><b>{each === "RIDER" ? "I want to ride" : "I want to drive"}</b></label>
              ))}
            </fieldset>
          </Form>
          <p className="below">Already have an account? <Link href="/sign-in" className="plain">Sign in</Link></p>
        </>
      ) : (
        <>
          <Form action="Sign in" busyText="Signing you in" fields={[email, { name: "password", label: "Password", type: "password", autoComplete: "current-password", enterKeyHint: "go" }]} onSubmit={async (values) => onEnter(await call<Me>("POST", "/session", values))} />
          <p className="below">New to Teevra? <Link href="/register" className="plain">Create an account</Link></p>
          {lab && (
            <section className="guests" aria-labelledby="guests">
              <h2 id="guests">Demo accounts</h2>
              <p className="soft">Press one to sign in with it. All of them use the password <b>{lab.accounts[0].password}</b>.</p>
              <ul className="rows">{lab.accounts.map((guest) => <li key={guest.email}><Button className="row" onPress={async () => onEnter(await demo(lab, guest.role))}><span className="face" aria-hidden="true">{guest.name[0]}</span><span><b>{PEOPLE[guest.role]}</b><small>{guest.email}</small></span></Button></li>)}</ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}

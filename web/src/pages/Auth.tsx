import { useEffect, useRef, useState } from "react";
import { call, type Lab, type Me, type Role } from "../api";
import type { CityScene } from "../city/scene";
import { back, go } from "../router";
import { Form, Link, type FieldProps } from "../ui/kit";
import { Vehicle } from "../ui/motion";
import { StepHead } from "../ui/Shell";

const email: FieldProps = { name: "email", label: "Email", type: "email", inputMode: "email", autoComplete: "email", autoCapitalize: "none", spellCheck: false, enterKeyHint: "next" };
const PEOPLE = { RIDER: "Passenger", DRIVER: "Driver", CONTROLLER: "Control room" };

/** Signing in and creating an account. On a phone, these pages use the whole screen. */
export function Auth({ scene, path, lab, suggested = null, onEnter }: { scene: CityScene; path: string; lab: Lab | null; suggested?: Role | null; onEnter: (me: Me) => void }) {
  const joining = path === "/register";
  const [role, setRole] = useState<"RIDER" | "DRIVER">("RIDER");
  // A demo account only fills in the form. Signing in is still up to the person.
  const [guest, setGuest] = useState(() => lab?.accounts.find((account) => account.role === suggested) ?? null);
  const page = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!guest || joining) return;
    scrollTo({ top: 0, behavior: "smooth" });
    page.current?.querySelector<HTMLButtonElement>(".form .button")?.focus({ preventScroll: true });
  }, [guest, joining]);
  useEffect(() => { document.title = joining ? "Create your account - Teevra" : "Sign in - Teevra"; }, [joining]);
  useEffect(() => {
    scene.showLayers({ surge: false, zones: false });
    scene.setFree(false);
    scene.fly(scene.shotOf("Charminar", 95, 1.08, 0.5), 1.2, 0.05);
    scene.setPadding(innerWidth < 760 ? 0 : 460, 0);
    return () => { scene.setFree(true); scene.setPadding(0, 0); };
  }, [scene]);
  return (
    <main className="auth" key={path} ref={page}>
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
          <Form key={guest?.email ?? "own"} action="Sign in" busyText="Signing you in" fields={[{ ...email, defaultValue: guest?.email }, { name: "password", defaultValue: guest?.password, label: "Password", type: "password", autoComplete: "current-password", enterKeyHint: "go" }]} onSubmit={async (values) => onEnter(await call<Me>("POST", "/session", values))} />
          <p className="below">New to Teevra? <Link href="/register" className="plain">Create an account</Link></p>
        </>
      )}
      {lab && (
        <section className={`guests${joining ? " compact" : ""}`} aria-labelledby="guests">
          <h2 id="guests">{joining ? "Or use a demo account" : "Demo accounts"}</h2>
          <p className="soft">{joining ? "Press one to go to a filled-in sign-in." : <>Press one to fill in the form, then press <b>Sign in</b>.</>} The password is always <b>{lab.accounts[0].password}</b>.</p>
          <ul className="rows">{lab.accounts.map((each) => <li key={each.email}><button type="button" className="row" aria-pressed={!joining && each === guest} onClick={() => { setGuest(each); if (joining) go("/sign-in", true); }}><span className="face" aria-hidden="true">{each.name[0]}</span><span><b>{PEOPLE[each.role]}</b><small>{each.email}</small></span></button></li>)}</ul>
        </section>
      )}
    </main>
  );
}

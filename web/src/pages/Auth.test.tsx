import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CityScene } from "../city/scene";
import { Auth } from "./Auth";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const box = document.createElement("div");
document.body.append(box);
let root: ReturnType<typeof createRoot>;
beforeEach(() => { root = createRoot(box); });
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); });

const nothing = () => {};
const scene = { showLayers: nothing, setFree: nothing, fly: nothing, setPadding: nothing, shotOf: nothing } as unknown as CityScene;
const answer = (status: number, body: unknown) => ({ ok: status < 400, status, headers: new Headers({ "Content-Type": "application/json" }), text: async () => JSON.stringify(body) });
const show = (path: string, onEnter = vi.fn()) => { act(() => root.render(<Auth scene={scene} path={path} lab={null} onEnter={onEnter} />)); return onEnter; };
const fill = (name: string, value: string) => { (box.querySelector(`[name=${name}]`) as HTMLInputElement).value = value; };
const send = () => act(async () => { box.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });

it("signs in with what was typed", async () => {
  const me = { id: "1", name: "Eshwar", email: "eshwar@example.com", role: "RIDER" };
  const request = vi.fn(async () => answer(200, me));
  vi.stubGlobal("fetch", request);
  const entered = show("/sign-in");
  fill("email", "eshwar@example.com");
  fill("password", "demo-password");
  await send();
  expect(request).toHaveBeenCalledWith("/api/session", expect.objectContaining({ method: "POST", body: JSON.stringify({ email: "eshwar@example.com", password: "demo-password" }) }));
  expect(entered).toHaveBeenCalledWith(me);
});

it("says what is wrong and keeps what was typed", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => answer(401, { detail: "Email or password is wrong" })));
  const entered = show("/sign-in");
  fill("email", "eshwar@example.com");
  await send();
  expect(box.querySelector("[role=alert]")!.textContent).toBe("Email or password is wrong");
  expect((box.querySelector("[name=email]") as HTMLInputElement).value).toBe("eshwar@example.com");
  expect(entered).not.toHaveBeenCalled();
});

it("registers a driver and leads to the first mistake", async () => {
  const request = vi.fn(async (_path: string, _options: { body: string }) => answer(422, { detail: "Check your input", fields: { email: "Enter a full email address" } }));
  vi.stubGlobal("fetch", request);
  show("/register");
  act(() => (box.querySelector("[value=DRIVER]") as HTMLInputElement).click());
  fill("name", "Kiran");
  await send();
  expect(JSON.parse(request.mock.calls[0][1].body)).toMatchObject({ name: "Kiran", role: "DRIVER" });
  expect(document.activeElement).toBe(box.querySelector("[name=email]"));
});

it("only fills in the form when a demo account is chosen", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  vi.stubGlobal("scrollTo", nothing);
  const lab = { servers: [], phoneUrl: null, accounts: [{ role: "DRIVER" as const, name: "Akhilesh", email: "akhilesh@example.com", password: "demo-password" }] };
  const entered = vi.fn();
  act(() => root.render(<Auth scene={scene} path="/sign-in" lab={lab} onEnter={entered} />));
  act(() => (box.querySelector(".guests button") as HTMLButtonElement).click());
  expect((box.querySelector("[name=email]") as HTMLInputElement).value).toBe("akhilesh@example.com");
  expect((box.querySelector("[name=password]") as HTMLInputElement).value).toBe("demo-password");
  expect(request).not.toHaveBeenCalled();
  expect(entered).not.toHaveBeenCalled();
});

it("leads from registering to a sign-in that is filled in", () => {
  vi.stubGlobal("scrollTo", nothing);
  const lab = { servers: [], phoneUrl: null, accounts: [{ role: "RIDER" as const, name: "Eshwar", email: "eshwar@example.com", password: "demo-password" }] };
  act(() => root.render(<Auth scene={scene} path="/register" lab={lab} onEnter={nothing} />));
  act(() => (box.querySelector(".guests button") as HTMLButtonElement).click());
  expect(location.pathname).toBe("/sign-in");
  act(() => root.render(<Auth scene={scene} path="/sign-in" lab={lab} onEnter={nothing} />));
  expect((box.querySelector("[name=email]") as HTMLInputElement).value).toBe("eshwar@example.com");
});

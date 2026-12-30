import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { Roll, Slide } from "./motion";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const box = document.createElement("div");
document.body.append(box);
let root = createRoot(box);
afterEach(() => { act(() => root.unmount()); root = createRoot(box); });

/** What somebody sees: one digit of each wheel, and everything between them. */
const seen = () => [...box.querySelectorAll(".roll > [aria-hidden] > span")].map((part) => {
  const strip = part.classList.contains("wheel") ? (part.firstElementChild as HTMLElement) : null;
  return strip ? strip.children[Number(/-?(\d+)em/.exec(strip.style.transform)?.[1])].textContent : part.textContent;
}).join("");

it("rolls to every number, also when it gets longer or shorter", () => {
  for (const text of ["986", "1,007", "999", "₹2,98,703", "₹76", "12 min", "–"]) {
    act(() => root.render(<Roll text={text} />));
    expect(seen()).toBe(text.replace(" ", "\u00a0"));
    expect(box.querySelector(".hidden")!.textContent).toBe(text);
  }
});

it("books only when slid to the end, or with the keyboard", async () => {
  const done = vi.fn(async () => {});
  act(() => root.render(<Slide onDone={done}>Book</Slide>));
  const button = box.querySelector("button")!;
  Object.defineProperty(button, "clientWidth", { value: 364 });
  button.setPointerCapture = () => {};
  const pointer = (type: string, clientX: number) => act(async () => { button.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX })); });
  await pointer("pointerdown", 0);
  await pointer("pointermove", 150);
  await pointer("pointerup", 150);
  expect(done).not.toHaveBeenCalled();
  await pointer("pointerdown", 0);
  await pointer("pointerup", 290);
  expect(done).toHaveBeenCalledTimes(1);
  await act(async () => { button.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
  expect(done).toHaveBeenCalledTimes(2);
});

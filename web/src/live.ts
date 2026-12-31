import { useSyncExternalStore } from "react";
import { call, Refusal, type Conditions, type DriverView, type Report, type Trip } from "./api";
import { type Car, readCars } from "./city/map";
import type { CityEvent } from "./city/scene";

/** Everything the server tells us while the page is open. */
export type View = {
  online: boolean; server: string; pace: number; roundTrip: number | null; cars: number;
  conditions: Conditions | null; trip: Trip | null; driver: DriverView | null; report: Report | null;
};

type Message =
  | { t: "hello"; data: { server: string; pace: number } }
  | { t: "conditions"; data: Conditions }
  | { t: "surge"; data: Record<string, number> }
  | { t: "events"; data: CityEvent[] }
  | { t: "trip"; data: Trip | null }
  | { t: "driver"; data: DriverView }
  | { t: "control"; data: Report }
  | { t: "ping"; at: number };

const EMPTY: View = { online: false, server: "", pace: 1, roundTrip: null, cars: 0, conditions: null, trip: null, driver: null, report: null };

class Live {
  view = EMPTY;
  /** The city listens here. It gets the cars twice a second, which is too often for React. */
  onCars: (cars: Car[]) => void = () => {};
  onEvents: (events: CityEvent[]) => void = () => {};
  onSurge: (factors: Record<string, number>) => void = () => {};
  /** The latest prices, for a city that is drawn only later. */
  surge: Record<string, number> = {};

  private socket: WebSocket | null = null;
  private watchers = new Set<() => void>();
  private retries = 0;
  private timer = 0;
  private attempt = 0;
  private lastHeard = 0;

  constructor() {
    setInterval(() => this.ping(), 4000);
    addEventListener("online", () => !this.socket && this.connect());
  }

  subscribe = (watcher: () => void) => {
    this.watchers.add(watcher);
    return () => this.watchers.delete(watcher);
  };

  private show(change: Partial<View>) {
    this.view = { ...this.view, ...change };
    this.watchers.forEach((watcher) => watcher());
  }

  /** Starts again as whoever is signed in now. */
  restart() {
    const old = this.socket;
    this.socket = null;
    old?.close();
    this.view = { ...EMPTY, conditions: this.view.conditions, cars: this.view.cars };
    this.connect();
  }

  private connect() {
    clearTimeout(this.timer);
    const { VITE_LIVE_URL: elsewhere } = import.meta.env;
    if (!elsewhere) return this.open(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live`);
    // The browser doesn't send our cookie to another address, so we bring a ticket. Without an account there is none.
    const attempt = ++this.attempt;
    const current = (action: () => void) => attempt === this.attempt && action();
    call<{ ticket: string }>("GET", "/session/ticket").then(
      ({ ticket }) => current(() => this.open(`${elsewhere}?ticket=${ticket}`)),
      (problem) => current(() => (problem instanceof Refusal && problem.status === 401 ? this.open(elsewhere) : this.lost())),
    );
  }

  private open(url: string) {
    const socket = new WebSocket(url);
    socket.binaryType = "arraybuffer";
    this.socket = socket;
    this.lastHeard = Date.now();
    socket.onmessage = (event) => {
      if (socket !== this.socket) return;
      this.lastHeard = Date.now();
      if (event.data instanceof ArrayBuffer) {
        const cars = readCars(event.data);
        this.onCars(cars);
        if (cars.length !== this.view.cars) this.show({ cars: cars.length });
      } else {
        this.receive(JSON.parse(event.data));
      }
    };
    socket.onclose = () => socket === this.socket && this.lost();
  }

  private lost() {
    this.socket = null;
    this.show({ online: false, roundTrip: null });
    // Waits a little longer each time, and never exactly as long as everybody else.
    this.timer = window.setTimeout(() => this.connect(), Math.min(5000, 150 * 2 ** this.retries++) * (0.5 + Math.random()));
  }

  private receive(message: Message) {
    switch (message.t) {
      case "hello":
        this.retries = 0;
        this.show({ online: true, ...message.data });
        this.ping();
        break;
      case "conditions": return this.show({ conditions: message.data });
      case "trip": return this.show({ trip: message.data });
      case "driver": return this.show({ driver: message.data });
      case "control": return this.show({ report: message.data });
      case "events": return this.onEvents(message.data);
      case "surge":
        this.surge = { ...this.surge, ...message.data };
        return this.onSurge(message.data);
      case "ping": return this.show({ roundTrip: performance.now() - message.at });
    }
  }

  private ping() {
    if (!this.socket) return;
    if (Date.now() - this.lastHeard > 10_000) {
      const socket = this.socket;
      this.lost();
      socket.close();
    } else if (this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ t: "ping", at: Math.round(performance.now() * 10) / 10 }));
    }
  }
}

export const live = new Live();
export const useLive = () => useSyncExternalStore(live.subscribe, () => live.view);

export class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

const token = () => decodeURIComponent(document.cookie.match(/(?:^|; )XSRF-TOKEN=([^;]*)/)?.[1] ?? "");

export async function call<T = void>(method: string, path: string, body?: unknown, again = false): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (method !== "GET") headers["X-XSRF-TOKEN"] = token();
  let response: Response;
  try {
    response = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Refusal(0, "Teevra can't be reached. Check your connection and try again.");
  }
  if (response.status === 403 && method !== "GET" && !again) {
    // The token for changes may be missing, for example after cookies were deleted. Any answer brings a new one.
    await fetch("/api/city", { cache: "no-store" });
    return call(method, path, body, true);
  }
  const text = await response.text();
  const isJson = response.headers.get("Content-Type")?.includes("json");
  // A host may answer in place of a server that is still waking up, with a page of its own.
  if (response.ok && text && !isJson) throw new Refusal(0, "Teevra is still waking up. Try again in a minute.");
  const answer = text && isJson ? JSON.parse(text) : null;
  if (!response.ok) throw new Refusal(response.status, answer?.detail ?? "Something went wrong. Try again.", answer?.fields);
  return answer as T;
}

export type Role = "RIDER" | "DRIVER" | "CONTROLLER";
export type Me = { id: string; email: string; name: string; role: Role };
export type Kind = "AUTO" | "CAB";
export type Quote = { id: string; kind: Kind; surge: number; farePaise: number; meters: number; seconds: number; pickupSeconds: number | null };
export type Quotes = { choices: Quote[]; route: number[] };
export type Status = "SEARCHING" | "OFFERED" | "ASSIGNED" | "ARRIVED" | "RIDING" | "COMPLETED" | "CANCELLED" | "UNSERVED";
export type Trip = {
  id: string; status: Status; kind: Kind; rider: string; pickup: { junction: number; name: string }; dropoff: { junction: number; name: string };
  farePaise: number; fare: { base: number; distance: number; time: number; surge: number }; surge: number; meters: number; seconds: number;
  driver: { id: number; name: string; kind: Kind; plate: string; rating: number } | null;
  route: number[] | null; etaSeconds: number | null; offerUntil: string | null; requestedAt: string; endedAt: string | null; stars: number | null;
};
export type DriverView = {
  driver: { id: number; name: string; kind: Kind; plate: string; rating: number; status: "OFFLINE" | "FREE" | "OFFERED" | "BUSY"; junction: number; goal: number | null };
  trip: Trip | null; todayPaise: number; todayTrips: number;
};
export type Settings = { drivers: number; demand: number; rushHour: boolean; rain: boolean };
export type Conditions = { settings: Settings; closedStreets: number[] };
export type Moment = { requested: number; completed: number; waitSeconds: number };
export type Report = {
  totals: { online: number; free: number; waiting: number; underway: number; completed: number; lost: number; revenuePaise: number; waitSeconds: number };
  moments: Moment[]; zones: { zone: number; owner: string | null; epoch: number; waiting: number }[]; servers: string[];
  matching: { rounds: number; seconds: number; simpleSeconds: number; slowestMillis: number };
  audit: { doubleBooked: number; disagreeing: number; outOfOrder: number };
};
export type Lab = { servers: { name: string; running: boolean }[]; accounts: { role: Role; name: string; email: string; password: string }[]; phoneUrl: string | null; maxDrivers?: number };

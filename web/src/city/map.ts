export type Place = { name: string; sort: string; junction: number; x: number; y: number };
export type Drawing = {
  width: number; height: number; zoneColumns: number; zoneRows: number;
  /** x, y, column and row of each junction. */
  junctions: number[];
  /** Start, end and kind of each street. */
  streets: number[];
  /** Points in the middle of the river. */
  river: number[]; riverHalfWidth: number;
  /** Shores and lines as x, y, x, y. */
  lakes: number[][]; metro: number[][];
  parks: { x: number; y: number; radiusX: number; radiusY: number }[];
  districts: { name: string; x: number; y: number }[];
  places: Place[];
};

export const STREET = 0, AVENUE = 1, BRIDGE = 2;

/** The map with a few helpers for finding things on it. */
export class CityMap {
  readonly count: number;
  readonly streetCount: number;
  constructor(readonly drawing: Drawing) {
    this.count = drawing.junctions.length / 4;
    this.streetCount = drawing.streets.length / 3;
  }

  x = (junction: number) => this.drawing.junctions[junction * 4];
  y = (junction: number) => this.drawing.junctions[junction * 4 + 1];
  street = (i: number) => {
    const { streets } = this.drawing;
    return { from: streets[i * 3], to: streets[i * 3 + 1], kind: streets[i * 3 + 2] };
  };

  nearestJunction(x: number, y: number) {
    let best = 0;
    let distance = Infinity;
    for (let i = 0; i < this.count; i++) {
      const d = (this.x(i) - x) ** 2 + (this.y(i) - y) ** 2;
      if (d < distance) [best, distance] = [i, d];
    }
    return best;
  }

  nearestStreet(x: number, y: number) {
    let best = 0;
    let distance = Infinity;
    for (let i = 0; i < this.streetCount; i++) {
      const { from, to } = this.street(i);
      const [ax, ay, bx, by] = [this.x(from), this.y(from), this.x(to), this.y(to)];
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
      const d = (ax + (bx - ax) * t - x) ** 2 + (ay + (by - ay) * t - y) ** 2;
      if (d < distance) [best, distance] = [i, d];
    }
    return best;
  }

  /** The same description that the server gives. */
  describe(junction: number) {
    const near = this.drawing.places
      .map((place) => ({ place, distance: Math.hypot(this.x(place.junction) - this.x(junction), this.y(place.junction) - this.y(junction)) }))
      .sort((a, b) => a.distance - b.distance)[0];
    if (near.distance < 1) return near.place.name;
    if (near.distance < 900) return `Near ${near.place.name}`;
    const [x, y] = [this.x(junction), this.y(junction)];
    return [...this.drawing.districts].sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0].name;
  }

  riverY(x: number) {
    const { river } = this.drawing;
    const i = Math.max(0, Math.min(river.length / 2 - 2, Math.floor(x / 300) + 4));
    const t = (x - river[i * 2]) / 300;
    return river[i * 2 + 1] + (river[i * 2 + 3] - river[i * 2 + 1]) * t;
  }

  inLake(x: number, y: number) {
    return this.drawing.lakes.some((shore) => {
      let inside = false;
      for (let i = 0, j = shore.length - 2; i < shore.length; j = i, i += 2) {
        if (shore[i + 1] > y !== shore[j + 1] > y && x < shore[i] + ((shore[j] - shore[i]) * (y - shore[i + 1])) / (shore[j + 1] - shore[i + 1])) inside = !inside;
      }
      return inside;
    });
  }

  inPark(x: number, y: number, margin = 1) {
    return this.drawing.parks.some((p) => ((x - p.x) / (p.radiusX * margin)) ** 2 + ((y - p.y) / (p.radiusY * margin)) ** 2 < 1);
  }
}

/** Ten bytes per car, as written by Fleet.java. */
export type Car = { id: number; x: number; y: number; heading: number; cab: boolean; state: number };
export const FREE = 0, TO_PICKUP = 1, RIDING = 2;

export function readCars(frame: ArrayBuffer): Car[] {
  const view = new DataView(frame);
  const cars: Car[] = [];
  for (let at = 0; at + 10 <= view.byteLength; at += 10) {
    const flags = view.getUint8(at + 7);
    cars.push({
      id: view.getUint16(at), x: view.getUint16(at + 2) / 2, y: view.getUint16(at + 4) / 2,
      heading: (view.getUint8(at + 6) / 256) * Math.PI * 2, cab: (flags >> 4 & 1) === 1, state: flags & 15,
    });
  }
  return cars;
}

const HEX = 780;
/** The middle of a hexagon, as numbered by HexGrid.java. */
export function hexCenter(cell: number): [number, number] {
  const q = (cell % 64) - 20;
  const r = Math.floor(cell / 64) - 5;
  return [HEX * Math.sqrt(3) * (q + r / 2), HEX * 1.5 * r];
}

/** A small random generator that draws the same buildings on every screen. */
export function seeded(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

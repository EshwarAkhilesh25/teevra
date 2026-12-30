import { expect, it } from "vitest";
import { CityMap, hexCenter, readCars, RIDING, seeded } from "./map";

it("reads cars as the server writes them", () => {
  const frame = new DataView(new ArrayBuffer(20));
  frame.setUint16(10, 513);
  frame.setUint16(12, 24300 * 2 - 1);
  frame.setUint16(14, 201);
  frame.setUint8(16, 64);
  frame.setUint8(17, (1 << 4) | RIDING);
  const [first, second] = readCars(frame.buffer);
  expect(first).toEqual({ id: 0, x: 0, y: 0, heading: 0, cab: false, state: 0 });
  expect(second).toEqual({ id: 513, x: 24299.5, y: 100.5, heading: Math.PI / 2, cab: true, state: RIDING });
});

it("draws neighbouring hexagons side by side", () => {
  const cell = (q: number, r: number) => (r + 5) * 64 + q + 20;
  expect(hexCenter(cell(0, 0))).toEqual([0, 0]);
  const apart = (a: number, b: number) => Math.hypot(hexCenter(a)[0] - hexCenter(b)[0], hexCenter(a)[1] - hexCenter(b)[1]);
  for (const neighbour of [cell(5, 4), cell(4, 5), cell(3, 5), cell(3, 4), cell(4, 3), cell(5, 3)]) expect(apart(cell(4, 4), neighbour)).toBeCloseTo(780 * Math.sqrt(3));
});

it("finds what is nearest to where somebody pressed", () => {
  const map = new CityMap({
    width: 200, height: 100, zoneColumns: 1, zoneRows: 1, junctions: [0, 0, 0, 0, 100, 0, 1, 0, 100, 100, 1, 1], streets: [0, 1, 0, 1, 2, 1],
    river: [], riverHalfWidth: 0, lakes: [[10, 10, 30, 10, 30, 30, 10, 30]], metro: [], parks: [{ x: 50, y: 50, radiusX: 20, radiusY: 10 }], districts: [{ name: "Old Gate", x: 0, y: 0 }], places: [{ name: "Clock", sort: "sight", junction: 2, x: 100, y: 100 }],
  });
  expect(map.nearestJunction(80, 20)).toBe(1);
  expect(map.nearestStreet(50, 9)).toBe(0);
  expect(map.nearestStreet(93, 60)).toBe(1);
  expect(map.describe(2)).toBe("Clock");
  expect(map.describe(1)).toBe("Near Clock");
  expect(map.inLake(20, 20)).toBe(true);
  expect(map.inLake(40, 20)).toBe(false);
  expect(map.inPark(65, 50)).toBe(true);
  expect(map.inPark(50, 65)).toBe(false);
});

it("builds the same city for everybody", () => {
  const [a, b] = [seeded(23), seeded(23)];
  expect([a(), a(), a()]).toEqual([b(), b(), b()]);
});

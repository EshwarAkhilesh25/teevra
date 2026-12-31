import * as THREE from "three";
import { MapControls } from "three/examples/jsm/controls/MapControls.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { buildCableBridge, buildLandmarks, FREE_SPACE, type Spot } from "./landmarks";
import * as look from "./look";
import { AVENUE, BRIDGE, type Car, type CityMap, FREE, hexCenter, RIDING, seeded, TO_PICKUP } from "./map";

/** Thirty metres of the city are one unit of the scene, and the middle of the map is its origin. */
const SCALE = 1 / 30;
const MOST_CARS = 3200;
const MOST_RINGS = 140;
const MOST_SPARKS = 220;
const RING_SECONDS = 1.7;

type Moving = Car & { fromX: number; fromY: number; fromHeading: number; since: number; shownX: number; shownY: number; shownHeading: number; speed: number };
type Label = { element: HTMLElement; at: THREE.Vector3; far: number; close?: number };
export type Pin = { junction: number; sort: "pickup" | "dropoff"; label: string };
export type CityEvent = { kind: "request" | "pickup" | "dropoff" | "lost"; x: number; y: number };
export type Picked = { junction: number; street: number };
/** Where the camera looks, and from where. Angles are in radians, `turn` is a compass direction. */
export type Shot = { x: number; z: number; distance: number; tilt: number; turn: number };

type Options = { labels: HTMLElement; still: boolean; onPick?: (picked: Picked) => void };

const remember = {
  get: () => { try { return localStorage.getItem("teevra.modesty"); } catch { return null; } },
  set: (value: number) => { try { localStorage.setItem("teevra.modesty", String(value)); } catch { /* Then it is found out again. */ } },
};

/** Draws the city and everything that moves in it. Knows nothing about rides or people. */
export class CityScene {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 1, 4000);
  private controls: MapControls;
  private frame = 0;
  private before = performance.now();
  private born = performance.now();
  private resized: ResizeObserver;
  private sharpness = Math.min(devicePixelRatio, innerWidth < 720 ? 1.6 : 1.75);
  private slowness: number[] = [];
  /** How much beauty this device has given up so far. Remembered, so that it starts smoothly next time. */
  private modesty = Number(remember.get() ?? 0);

  private cars = new Map<number, Moving>();
  private lastFrame = 0;
  private frameGap = 500;
  private autos!: THREE.InstancedMesh;
  private cabs!: THREE.InstancedMesh;
  private trails!: THREE.InstancedMesh;
  private rings!: THREE.InstancedMesh;
  private ringList: { x: number; z: number; since: number; color: THREE.Color; size: number }[] = [];
  private sparks!: THREE.Points;
  private sparkList: { x: number; y: number; z: number; vx: number; vy: number; vz: number; since: number; color: THREE.Color }[] = [];
  private surge!: THREE.InstancedMesh;
  private surgeCells = new Map<number, number>();
  private zones!: THREE.InstancedMesh;
  private zoneFloors!: THREE.InstancedMesh;
  private closed = new THREE.Group();
  private route: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> | null = null;
  private routeDrawn = 0;
  private pins = new THREE.Group();
  private radar!: THREE.Mesh;
  private rain!: THREE.LineSegments;
  private trains: { mesh: THREE.Group; line: [number, number][]; lengths: number[]; at: number; way: number }[] = [];
  private bridge: ((time: number) => void) | null = null;
  private labels: Label[] = [];
  private pinLabels: Label[] = [];
  private followLabel = document.createElement("span");
  private following: number | null = null;
  /** Whether the camera follows the car, too. It stops when somebody moves the map. */
  private leading = false;
  /** Somebody has moved the map since we last chose the view. */
  private touched = false;
  /** Shows again what the page last wanted to show. */
  private lastView = () => {};
  private goal: Shot | null = null;
  private pace = 2.6;
  private drift = 0;
  private padding = [0, 0];
  /** Names on the map stay below this line, where something else is written. */
  clearTop = 0;
  /** What should stay in view, until the camera has something else to do. */
  private framed: number[] | null = null;

  constructor(private canvas: HTMLCanvasElement, private city: CityMap, private options: Options) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    this.scene.add(new THREE.Mesh(new THREE.SphereGeometry(2200, 32, 20), look.sky()));
    this.build();
    this.controls = new MapControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.08, minDistance: 22, maxDistance: 1500, minPolarAngle: 0.1, maxPolarAngle: 1.36, zoomToCursor: true });
    // Two fingers zoom and move. If they could also turn and tip the map, that would happen by accident all the time.
    this.controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    this.controls.addEventListener("start", () => {
      this.goal = this.framed = null;
      this.leading = false;
      this.drift = 0;
      this.touched = true;
      this.canvas.dispatchEvent(new Event("moved"));
    });
    this.place({ x: 0, z: 40, distance: 620, tilt: 0.7, turn: 0 });
    if (options.still) look.uniforms.rise.value = 1;
    if (this.modesty === 0) this.light();
    this.sharpness = Math.max(1, this.sharpness - Math.max(0, this.modesty - 1) * 0.35);
    this.resized = new ResizeObserver(() => this.resize());
    this.resized.observe(canvas.parentElement!);
    this.resize();
    let downAt = [0, 0];
    canvas.addEventListener("pointerdown", (event) => (downAt = [event.clientX, event.clientY]));
    canvas.addEventListener("pointerup", (event) => {
      if (event.button === 0 && Math.hypot(event.clientX - downAt[0], event.clientY - downAt[1]) < 7) this.pick(event);
    });
    this.loop();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resized.disconnect();
    this.controls.dispose();
    this.scene.traverse((item) => {
      if (item instanceof THREE.Mesh || item instanceof THREE.LineSegments || item instanceof THREE.Points) {
        item.geometry.dispose();
        (item.material as THREE.Material).dispose();
      }
    });
    this.composer?.dispose();
    this.renderer.dispose();
    this.options.labels.replaceChildren();
  }

  /** Lets bright things glow. Slow devices lose this first, see {@link watchSpeed}. */
  private light() {
    this.composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.55, 0.62);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
  }

  X = (x: number) => (x - this.city.drawing.width / 2) * SCALE;
  Z = (y: number) => (y - this.city.drawing.height / 2) * SCALE;
  private spot = (junction: number) => new THREE.Vector3(this.X(this.city.x(junction)), 0, this.Z(this.city.y(junction)));

  // ---------- building the city ----------

  private build() {
    const plane = new THREE.Mesh(new THREE.PlaneGeometry(3600, 3600).rotateX(-Math.PI / 2), look.ground());
    this.scene.add(plane);
    this.buildWater();
    this.buildParks();
    this.buildStreets();
    this.buildHouses();
    this.buildLandmarks();
    this.buildMetro();
    this.buildCars();
    this.buildEffects();
    this.buildLabels();
    this.scene.add(this.closed, this.pins);
  }

  /** A flat band through a list of points. */
  private band(points: [number, number][], width: number, height: number) {
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    let length = 0;
    points.forEach(([x, z], i) => {
      const [px, pz] = points[Math.max(0, i - 1)];
      const [nx, nz] = points[Math.min(points.length - 1, i + 1)];
      const size = Math.hypot(nx - px, nz - pz) || 1;
      const [sx, sz] = [(-(nz - pz) / size) * (width / 2), ((nx - px) / size) * (width / 2)];
      if (i) length += Math.hypot(x - px, z - pz);
      positions.push(x + sx, height, z + sz, x - sx, height, z - sz);
      uvs.push(length / width, 0, length / width, 1);
      if (i) indices.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2, i * 2 + 1, i * 2 - 1);
    });
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
  }

  private buildWater() {
    const { river, riverHalfWidth, lakes } = this.city.drawing;
    const paint = look.water();
    paint.side = THREE.DoubleSide;
    const points: [number, number][] = [];
    for (let i = 0; i < river.length; i += 2) points.push([this.X(river[i]), this.Z(river[i + 1])]);
    this.scene.add(new THREE.Mesh(this.band(points, riverHalfWidth * 1.8 * SCALE, 0.07), paint));
    for (const shore of lakes) {
      const corners: THREE.Vector2[] = [];
      for (let i = 0; i < shore.length; i += 2) corners.push(new THREE.Vector2(this.X(shore[i]), this.Z(shore[i + 1])));
      const smooth = new THREE.Shape(new THREE.SplineCurve([...corners, corners[0]]).getPoints(80));
      const geometry = new THREE.ShapeGeometry(smooth).rotateX(Math.PI / 2).translate(0, 0.08, 0);
      this.scene.add(new THREE.Mesh(geometry, paint));
      const rim = new THREE.SplineCurve([...corners, corners[0]]).getPoints(80).map((p) => [p.x, p.y] as [number, number]);
      this.scene.add(new THREE.Mesh(this.band(rim, 0.55, 0.12), new THREE.MeshBasicMaterial({ color: 0xffb765, side: THREE.DoubleSide })));
    }
  }

  private buildParks() {
    const random = seeded(11);
    const trees: THREE.Matrix4[] = [];
    const plant = (x: number, y: number) => {
      const size = 0.7 + random() * 0.8;
      trees.push(new THREE.Matrix4().makeScale(size, size * 1.3, size).setPosition(this.X(x), size * 1.2, this.Z(y)));
    };
    const lawn = new THREE.MeshBasicMaterial({ color: look.COLOR.park });
    for (const park of this.city.drawing.parks) {
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), lawn);
      mesh.scale.set(park.radiusX * SCALE, 1, park.radiusY * SCALE);
      mesh.position.set(this.X(park.x), 0.05, this.Z(park.y));
      this.scene.add(mesh);
      for (let i = 0; i < 190; i++) {
        const angle = random() * Math.PI * 2;
        const far = Math.sqrt(random()) * 0.95;
        const [x, y] = [park.x + Math.cos(angle) * park.radiusX * far, park.y + Math.sin(angle) * park.radiusY * far];
        if (!this.nearLandmark(this.X(x), this.Z(y), 1)) plant(x, y);
      }
    }
    for (let x = 0; x < this.city.drawing.width; x += 130) {
      for (const side of [-1, 1]) if (random() < 0.6) plant(x + random() * 60, this.city.riverY(x) + side * (this.city.drawing.riverHalfWidth + 25 + random() * 40));
    }
    const mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.2, 1), look.trees(), trees.length);
    trees.forEach((tree, i) => mesh.setMatrixAt(i, tree));
    this.scene.add(mesh);
  }

  private buildStreets() {
    const parts: Record<number, THREE.BufferGeometry[]> = { 0: [], 1: [], 2: [] };
    const widest = new Float32Array(this.city.count);
    for (let i = 0; i < this.city.streetCount; i++) {
      const { from, to, kind } = this.city.street(i);
      const width = kind === AVENUE ? 2.9 : kind === BRIDGE ? 2.7 : 1.1;
      widest[from] = Math.max(widest[from], width);
      widest[to] = Math.max(widest[to], width);
      const [a, b] = [this.spot(from), this.spot(to)];
      parts[kind].push(this.band([[a.x, a.z], [b.x, b.z]], width, kind === AVENUE ? 0.16 : kind === BRIDGE ? 0.3 : 0.13));
    }
    const paints = [look.road(look.COLOR.street, 0), look.road(look.COLOR.avenue, 1.5), look.road(look.COLOR.bridge, 1.7)];
    paints.forEach((paint, kind) => {
      paint.side = THREE.DoubleSide;
      this.scene.add(new THREE.Mesh(mergeGeometries(parts[kind]), paint));
    });
    // Discs close the gaps where streets meet at an angle.
    const disc = new THREE.CircleGeometry(0.5, 14).rotateX(-Math.PI / 2);
    const flat = (color: number) => new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color }), this.city.count);
    const [small, large] = [flat(look.COLOR.street), flat(look.COLOR.avenue)];
    for (let i = 0; i < this.city.count; i++) {
      const isLarge = widest[i] > 2;
      const at = this.spot(i);
      const none = new THREE.Matrix4().makeScale(0, 0, 0);
      const shown = new THREE.Matrix4().makeScale(widest[i], 1, widest[i]).setPosition(at.x, isLarge ? 0.15 : 0.12, at.z);
      small.setMatrixAt(i, isLarge ? none : shown);
      large.setMatrixAt(i, isLarge ? shown : none);
    }
    this.scene.add(small, large);
  }

  private nearLandmark(x: number, z: number, margin: number) {
    return this.city.drawing.places.some((place) => {
      const free = FREE_SPACE[place.name];
      return free !== undefined && Math.hypot(this.X(place.x) - x, this.Z(place.y) - z) < free + margin;
    });
  }

  /** Offices are tall in the west, Begumpet and Panjagutta grow, and the old city stays low. */
  private heightAt(x: number, y: number) {
    const near = (name: string, reach: number) => {
      const place = this.city.drawing.places.find((each) => each.name === name);
      return place ? Math.exp(-(((x - place.x) ** 2 + (y - place.y) ** 2) / reach ** 2)) : 0;
    };
    return Math.min(1, near("Cyber Towers", 1900) + near("Gachibowli Circle", 1700) + near("Inorbit Mall", 1300) * 0.8 + near("Panjagutta", 1300) * 0.4 + near("Begumpet", 1200) * 0.45 + near("Kukatpally", 1200) * 0.4);
  }

  private buildHouses() {
    const { junctions } = this.city.drawing;
    const random = seeded(23);
    const at = new Map<string, number>();
    for (let i = 0; i < this.city.count; i++) at.set(`${junctions[i * 4 + 2]},${junctions[i * 4 + 3]}`, i);
    const matrices: THREE.Matrix4[] = [];
    const up = new THREE.Vector3(0, 1, 0);
    for (const [key, a] of at) {
      const [column, row] = key.split(",").map(Number);
      const [b, c, d] = [at.get(`${column + 1},${row}`), at.get(`${column},${row + 1}`), at.get(`${column + 1},${row + 1}`)];
      if (b === undefined || c === undefined || d === undefined) continue;
      const [pa, pb, pc, pd] = [a, b, c, d].map((i) => [this.city.x(i), this.city.y(i)]);
      const point = (s: number, t: number) => [0, 1].map((k) => (pa[k] * (1 - s) + pb[k] * s) * (1 - t) + (pc[k] * (1 - s) + pd[k] * s) * t);
      const across = random() < 0.5 ? 3 : 2;
      const down = random() < 0.42 ? 3 : 2;
      for (let u = 0; u < across; u++) {
        for (let v = 0; v < down; v++) {
          if (random() < 0.05) continue;
          const s = 0.15 + ((u + 0.5) / across) * 0.7;
          const t = 0.15 + ((v + 0.5) / down) * 0.7;
          const [x, y] = point(s, t);
          // Bent blocks are narrower in some places, and their houses with them.
          const [left, right, top, bottom] = [point(0.15, t), point(0.85, t), point(s, 0.15), point(s, 0.85)];
          const width = (Math.hypot(right[0] - left[0], right[1] - left[1]) / across) * SCALE * (0.74 + random() * 0.17);
          const depth = (Math.hypot(bottom[0] - top[0], bottom[1] - top[1]) / down) * SCALE * (0.74 + random() * 0.17);
          if (width < 1.1 || depth < 1.1) continue;
          if (Math.abs(y - this.city.riverY(x)) < this.city.drawing.riverHalfWidth + 80 || this.city.inPark(x, y, 1.05) || this.inWater(x, y)) continue;
          const [px, pz] = [this.X(x), this.Z(y)];
          if (this.nearLandmark(px, pz, Math.max(width, depth) / 2)) continue;
          const tall = this.heightAt(x, y);
          const height = 0.85 + random() * 1.5 + tall * (1.5 + 13 * random() ** 1.8);
          const angle = Math.atan2(right[1] - left[1], right[0] - left[0]);
          matrices.push(new THREE.Matrix4().compose(new THREE.Vector3(px, 0, pz), new THREE.Quaternion().setFromAxisAngle(up, -angle), new THREE.Vector3(width, height, depth)));
        }
      }
    }
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), look.houses(), matrices.length);
    const color = new THREE.Color();
    matrices.forEach((matrix, i) => {
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color.set(look.COLOR.buildings[Math.floor(random() * 6)]));
    });
    mesh.frustumCulled = false;
    this.scene.add(mesh);
  }

  private inWater(x: number, y: number) {
    return [[0, 0], [110, 0], [-110, 0], [0, 110], [0, -110]].some(([dx, dy]) => this.city.inLake(x + dx, y + dy));
  }

  private buildLandmarks() {
    const { places, lakes, streets } = this.city.drawing;
    const spots: Spot[] = places.map((place) => ({ name: place.name, sort: place.sort, x: this.X(place.x), z: this.Z(place.y) }));
    const lake = lakes[0];
    let [x, y] = [0, 0];
    for (let i = 0; i < lake.length; i += 2) [x, y] = [x + lake[i], y + lake[i + 1]];
    const statue = { x: this.X(x / (lake.length / 2)), z: this.Z(y / (lake.length / 2)) };
    this.scene.add(buildLandmarks(spots, statue));
    // The cable bridge stands where a road crosses the second lake.
    const near = places.find((place) => place.name === "Cable Bridge");
    let best = -1;
    let distance = 1500;
    for (let i = 0; near && i < this.city.streetCount; i++) {
      const { from, to, kind } = this.city.street(i);
      const far = Math.hypot((this.city.x(from) + this.city.x(to)) / 2 - near.x, (this.city.y(from) + this.city.y(to)) / 2 - near.y);
      if (kind === BRIDGE && far < distance) [best, distance] = [i, far];
    }
    if (best >= 0) {
      const [a, b] = [this.spot(streets[best * 3]), this.spot(streets[best * 3 + 1])];
      const { bridge, tick } = buildCableBridge(a.x, a.z, b.x, b.z);
      this.scene.add(bridge);
      this.bridge = tick;
    }
  }

  /** The metro is scenery: it has no passengers, but Hyderabad wouldn't look right without it. */
  private buildMetro() {
    const deck = new THREE.MeshBasicMaterial({ color: 0x8086c9, side: THREE.DoubleSide });
    this.city.drawing.metro.forEach((points, index) => {
      const line: [number, number][] = [];
      for (let i = 0; i < points.length; i += 2) line.push([this.X(points[i]), this.Z(points[i + 1])]);
      this.scene.add(new THREE.Mesh(this.band(line, 0.75, 2.5), deck));
      const lengths = [0];
      for (let i = 1; i < line.length; i++) lengths.push(lengths[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
      const total = lengths[lengths.length - 1];
      const pillars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 2.5, 0.22).translate(0, 1.25, 0), new THREE.MeshBasicMaterial({ color: 0x4a4f93 }), Math.floor(total / 6));
      for (let i = 0; i < pillars.count; i++) {
        const { x, z } = along(line, lengths, i * 6);
        pillars.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, z));
      }
      this.scene.add(pillars);
      const coat = new THREE.MeshBasicMaterial({ color: index ? 0x8fd6ff : 0xffa0a8 });
      const lamp = new THREE.MeshBasicMaterial({ color: 0xfff6df });
      for (let i = 0; i < 6; i++) {
        const mesh = new THREE.Group();
        for (let wagon = 0; wagon < 3; wagon++) {
          const body = new THREE.Mesh(new THREE.BoxGeometry(2.5, 0.62, 0.6), coat);
          const windows = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.24, 0.63), lamp);
          body.position.set(0, 2.95, 0);
          windows.position.set(0, 3.03, 0);
          const pair = new THREE.Group();
          pair.add(body, windows);
          mesh.add(pair);
        }
        this.scene.add(mesh);
        this.trains.push({ mesh, line, lengths, at: ((i + 0.5) / 6) * total, way: i % 2 ? 1 : -1 });
      }
    });
  }

  private buildCars() {
    const piece = (geometry: THREE.BufferGeometry, part: number) => {
      geometry.setAttribute("part", new THREE.Float32BufferAttribute(new Array(geometry.getAttribute("position").count).fill(part), 1));
      return geometry;
    };
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, part: number) => piece(new THREE.BoxGeometry(w, h, d).translate(x, y, z), part);
    const lamps = (front: number, back: number, side: number) => [-side, side].flatMap((z) => [box(0.03, 0.05, 0.05, front, 0.12, z, 3), box(0.03, 0.05, 0.05, back, 0.13, z, 4)]);
    const auto = mergeGeometries([box(0.32, 0.13, 0.2, -0.02, 0.12, 0, 1), box(0.24, 0.11, 0.18, -0.03, 0.235, 0, 0), box(0.29, 0.04, 0.21, -0.03, 0.305, 0, 2), box(0.08, 0.11, 0.1, 0.17, 0.11, 0, 1), box(0.03, 0.06, 0.06, 0.215, 0.13, 0, 3), ...lamps(-0.18, -0.185, 0.07)]);
    const cab = mergeGeometries([box(0.5, 0.12, 0.23, 0, 0.11, 0, 1), box(0.27, 0.1, 0.2, -0.03, 0.215, 0, 0), box(0.24, 0.03, 0.19, -0.03, 0.275, 0, 2), ...lamps(0.25, -0.25, 0.08)]);
    const paint = look.cars();
    const make = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, MOST_CARS);
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.setColorAt(0, new THREE.Color());
      this.scene.add(mesh);
      return mesh;
    };
    this.autos = make(auto, paint);
    this.cabs = make(cab, paint);
    // From one length behind the car to a little in front of it.
    this.trails = make(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(-0.22, 0, 0), look.trails());
    this.trails.renderOrder = 2;
  }

  private buildEffects() {
    const glow = new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.rings = new THREE.InstancedMesh(new THREE.RingGeometry(0.86, 1, 40).rotateX(-Math.PI / 2), glow, MOST_RINGS);
    this.rings.frustumCulled = false;
    this.rings.count = 0;
    this.rings.setColorAt(0, new THREE.Color());

    const dots = new THREE.BufferGeometry();
    dots.setAttribute("position", new THREE.BufferAttribute(new Float32Array(MOST_SPARKS * 3), 3));
    dots.setAttribute("color", new THREE.BufferAttribute(new Float32Array(MOST_SPARKS * 3), 3));
    this.sparks = new THREE.Points(dots, new THREE.PointsMaterial({ size: 0.9, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, map: softDot() }));
    this.sparks.frustumCulled = false;

    this.surge = new THREE.InstancedMesh(new THREE.CylinderGeometry(23.6, 23.6, 1, 6, 1, true).translate(0, 0.5, 0), look.glass(0.42), 700);
    const { zoneColumns, zoneRows } = this.city.drawing;
    this.zones = new THREE.InstancedMesh(new THREE.CylinderGeometry(Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1, true, Math.PI / 4).translate(0, 0.5, 0), look.glass(0.95), zoneColumns * zoneRows);
    this.zoneFloors = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.17, depthWrite: false }), zoneColumns * zoneRows);
    for (const mesh of [this.surge, this.zones, this.zoneFloors]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      mesh.visible = false;
      mesh.setColorAt(0, new THREE.Color());
    }
    this.radar = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), look.radar());
    this.radar.visible = false;
    this.radar.renderOrder = 2;
    const drops: number[] = [];
    const random = seeded(5);
    for (let i = 0; i < 2600; i++) {
      const [x, y, z] = [random() * 700 - 350, random() * 260, random() * 700 - 350];
      drops.push(x, y, z, x + 0.5, y + 4.5, z);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(drops, 3));
    this.rain = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color: 0xa9b8ff, transparent: true, opacity: 0.38, depthWrite: false }));
    this.rain.visible = false;
    this.rain.frustumCulled = false;
    this.scene.add(this.rings, this.sparks, this.surge, this.zones, this.zoneFloors, this.radar, this.rain);
  }

  private buildLabels() {
    this.followLabel.className = "mine";
    this.options.labels.append(this.followLabel);
    const add = (text: string, x: number, y: number, height: number, name: string, far: number, close = 0) => {
      const element = document.createElement("span");
      element.className = name;
      element.textContent = text;
      this.options.labels.append(element);
      this.labels.push({ element, at: new THREE.Vector3(this.X(x), height, this.Z(y)), far, close });
    };
    for (const { name, x, y } of this.city.drawing.districts) add(name, x, y, 4, "district", 1500, 230);
    for (const place of this.city.drawing.places) add(place.name, place.x, place.y, FREE_SPACE[place.name] ? 13 : 7.5, "place", 250);
  }

  // ---------- what others may ask for ----------

  showCars(cars: Car[]) {
    const now = performance.now();
    if (this.lastFrame) this.frameGap += (Math.min(1500, Math.max(200, now - this.lastFrame)) - this.frameGap) * 0.2;
    this.lastFrame = now;
    const seen = new Set<number>();
    for (const car of cars) {
      seen.add(car.id);
      const old = this.cars.get(car.id);
      // A car that jumps was somewhere we didn't see, for example while the page was in the background.
      const near = old && Math.hypot(old.shownX - car.x, old.shownY - car.y) < 1800;
      this.cars.set(car.id, {
        ...car, since: now,
        fromX: near ? old.shownX : car.x, fromY: near ? old.shownY : car.y, fromHeading: near ? old.shownHeading : car.heading,
        shownX: near ? old.shownX : car.x, shownY: near ? old.shownY : car.y, shownHeading: near ? old.shownHeading : car.heading,
        speed: near ? old.speed * 0.6 + Math.hypot(old.shownX - car.x, old.shownY - car.y) * 0.4 : 0,
      });
    }
    for (const id of this.cars.keys()) if (!seen.has(id)) this.cars.delete(id);
  }

  showEvents(events: CityEvent[]) {
    if (document.hidden) return;
    const paint = { request: look.COLOR.amber, pickup: look.COLOR.aqua, dropoff: look.COLOR.rose, lost: look.COLOR.warning };
    for (const event of events) {
      if (this.ringList.length >= MOST_RINGS) this.ringList.shift();
      // Not all at once, although they arrive together.
      this.ringList.push({ x: this.X(event.x), z: this.Z(event.y), since: performance.now() + Math.random() * 400, color: new THREE.Color(paint[event.kind]), size: 7 });
    }
  }

  /** A small firework for somebody who has arrived. */
  celebrate(junction: number) {
    if (this.options.still) return;
    const at = this.spot(junction);
    const colors = [look.COLOR.amber, look.COLOR.rose, look.COLOR.aqua, look.COLOR.pearl];
    for (let burst = 0; burst < 3; burst++) {
      for (let i = 0; i < 60; i++) {
        const angle = Math.random() * Math.PI * 2;
        const rise = Math.acos(Math.random());
        const force = 9 + Math.random() * 9;
        this.sparkList.push({ x: at.x + (burst - 1) * 6, y: 12 + burst * 3, z: at.z, vx: Math.cos(angle) * Math.sin(rise) * force, vy: Math.cos(rise) * force, vz: Math.sin(angle) * Math.sin(rise) * force, since: performance.now() + burst * 320, color: new THREE.Color(colors[(burst + (i % 2)) % 4]) });
      }
      this.ringList.push({ x: at.x, z: at.z, since: performance.now() + burst * 320, color: new THREE.Color(colors[burst]), size: 26 });
    }
  }

  setSurge(factors: Record<string, number>) {
    for (const [cell, factor] of Object.entries(factors)) {
      if (factor > 1.02) this.surgeCells.set(Number(cell), factor);
      else this.surgeCells.delete(Number(cell));
    }
    const [low, middle, high] = [0xffd98a, 0xff9a3a, 0xff3f6c].map((hue) => new THREE.Color(hue));
    const matrix = new THREE.Matrix4();
    let i = 0;
    for (const [cell, factor] of this.surgeCells) {
      if (i >= 700) break;
      const [x, y] = hexCenter(cell);
      const share = Math.min(1, (factor - 1) / 1.2);
      this.surge.setMatrixAt(i, matrix.makeScale(1, 1.5 + share * 17, 1).setPosition(this.X(x), 0.3, this.Z(y)));
      this.surge.setColorAt(i++, share < 0.5 ? low.clone().lerp(middle, share * 2) : middle.clone().lerp(high, share * 2 - 1));
    }
    this.surge.count = i;
    this.surge.instanceMatrix.needsUpdate = true;
    this.surge.instanceColor!.needsUpdate = true;
  }

  showLayers({ surge, zones }: { surge: boolean; zones: boolean }) {
    this.surge.visible = surge;
    this.zones.visible = this.zoneFloors.visible = zones;
  }

  /** Colours each zone by the server that looks after it. `owners` holds numbers, -1 for nobody. */
  setZones(owners: number[]) {
    const { width, height, zoneColumns, zoneRows } = this.city.drawing;
    const [w, d] = [(width / zoneColumns) * SCALE, (height / zoneRows) * SCALE];
    owners.forEach((owner, zone) => {
      const [x, z] = [-width * SCALE * 0.5 + w * ((zone % zoneColumns) + 0.5), -height * SCALE * 0.5 + d * (Math.floor(zone / zoneColumns) + 0.5)];
      const color = new THREE.Color(owner < 0 ? look.COLOR.warning : look.COLOR.zones[owner % look.COLOR.zones.length]);
      for (const [mesh, tall, y] of [[this.zones, owner < 0 ? 5 : 16, 0.4], [this.zoneFloors, 1, 3.2]] as const) {
        mesh.setMatrixAt(zone, new THREE.Matrix4().makeScale(w - 3, tall, d - 3).setPosition(x, y, z));
        mesh.setColorAt(zone, color);
      }
    });
    for (const mesh of [this.zones, this.zoneFloors]) {
      mesh.count = owners.length;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  setClosed(streets: number[]) {
    this.closed.clear();
    const paint = new THREE.MeshBasicMaterial({ color: look.COLOR.warning, side: THREE.DoubleSide });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const i of streets) {
      const { from, to } = this.city.street(i);
      const [a, b] = [this.spot(from), this.spot(to)];
      this.closed.add(new THREE.Mesh(this.band([[a.x, a.z], [b.x, b.z]], 2.2, 0.42), paint));
      for (const share of [0.25, 0.75]) {
        const barrier = new THREE.Group();
        for (let part = 0; part < 5; part++) {
          const block = new THREE.Mesh(new THREE.BoxGeometry(0.4, 1.3, 0.62), part % 2 ? white : paint);
          block.position.set(0, 1.1, (part - 2) * 0.62);
          barrier.add(block);
        }
        barrier.position.copy(a).lerp(b, share);
        barrier.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
        this.closed.add(barrier);
      }
    }
  }

  setRain(raining: boolean) {
    this.rain.visible = raining && !this.options.still;
    look.uniforms.wet.value = raining ? 1.5 : 0.35;
  }

  setRoute(junctions: number[] | null) {
    // While somebody drives along it, the same route only gets shorter. It isn't drawn again then.
    const sameWay = this.route !== null && junctions !== null && junctions[junctions.length - 1] === this.route.userData.end;
    if (this.route) {
      this.scene.remove(this.route);
      this.route.geometry.dispose();
      this.route.material.dispose();
      this.route = null;
    }
    if (!junctions || junctions.length < 2) return;
    const points = junctions.map((j) => [this.X(this.city.x(j)), this.Z(this.city.y(j))] as [number, number]);
    // From far above, a line of its true width would disappear.
    const far = this.goal?.distance ?? this.camera.position.distanceTo(this.controls.target);
    const geometry = this.band(points, Math.max(1.9, far / 105), 0.6);
    const uv = geometry.getAttribute("uv");
    const paint = look.route(uv.getX(uv.count - 1));
    paint.side = THREE.DoubleSide;
    this.route = new THREE.Mesh(geometry, paint);
    this.route.userData.end = junctions[junctions.length - 1];
    this.route.renderOrder = 3;
    this.routeDrawn = sameWay || this.options.still ? 1 : 0;
    this.scene.add(this.route);
  }

  setPins(pins: Pin[]) {
    this.pins.clear();
    this.pinLabels.forEach(({ element }) => element.remove());
    this.pinLabels = [];
    for (const pin of pins) {
      const at = this.spot(pin.junction);
      const color = pin.sort === "pickup" ? look.COLOR.aqua : look.COLOR.rose;
      const paint = new THREE.MeshBasicMaterial({ color });
      const group = new THREE.Group();
      const head = new THREE.Mesh(pin.sort === "pickup" ? new THREE.SphereGeometry(1.25, 20, 14) : new THREE.OctahedronGeometry(1.6), paint);
      head.position.y = 8.6;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 8, 8).translate(0, 4, 0), paint);
      group.add(head, beam, new THREE.Mesh(new THREE.RingGeometry(1.2, 1.7, 32).rotateX(-Math.PI / 2).translate(0, 0.7, 0), paint));
      group.position.copy(at);
      group.userData.since = performance.now();
      this.pins.add(group);
      const element = document.createElement("span");
      element.className = `pin ${pin.sort}`;
      element.textContent = pin.label;
      this.options.labels.append(element);
      this.pinLabels.push({ element, at: new THREE.Vector3(at.x, 11, at.z), far: Infinity });
    }
  }

  /** Shows that we are looking for somebody around this junction. */
  search(junction: number | null) {
    this.radar.visible = junction !== null;
    if (junction !== null) this.radar.position.copy(this.spot(junction)).setY(0.8);
  }

  // ---------- the camera ----------

  private angles(): Shot {
    const away = this.camera.position.clone().sub(this.controls.target);
    const distance = away.length();
    return { x: this.controls.target.x, z: this.controls.target.z, distance, tilt: Math.acos(Math.min(1, away.y / distance)), turn: Math.atan2(away.x, away.z) };
  }

  private place(shot: Shot) {
    this.controls.target.set(shot.x, 0, shot.z);
    this.camera.position.set(shot.x + Math.sin(shot.tilt) * Math.sin(shot.turn) * shot.distance, Math.cos(shot.tilt) * shot.distance, shot.z + Math.sin(shot.tilt) * Math.cos(shot.turn) * shot.distance);
  }

  /** Glides to a shot. With `drift`, it then goes on circling slowly. */
  fly(shot: Shot, pace = 2.6, drift = 0) {
    this.goal = { ...shot };
    this.framed = null;
    this.pace = pace;
    this.drift = this.options.still ? 0 : drift;
    this.leading = false;
    this.remember(() => this.fly(shot, pace, drift));
  }

  private remember(view: () => void) {
    this.lastView = view;
    this.touched = false;
    this.canvas.dispatchEvent(new Event("returned"));
  }

  /** Back to the view of this page, after somebody has looked elsewhere. */
  goBack() {
    this.lastView();
  }

  /** Looks at a landmark from a good distance. */
  shotOf(name: string, distance: number, tilt: number, turn: number): Shot {
    const place = this.city.drawing.places.find((each) => each.name === name)!;
    return { x: this.X(place.x), z: this.Z(place.y), distance, tilt, turn };
  }

  /** On the opening page, touching the city would only get in the way of scrolling. */
  setFree(free: boolean) {
    this.controls.enabled = free;
    // Where the city is only a background, a finger on it scrolls the page.
    this.controls.domElement!.style.touchAction = free ? "none" : "auto";
  }

  get isFollowing() { return this.following !== null; }

  follow(car: number | null, label = "") {
    this.following = car;
    this.followLabel.textContent = label;
    if (car !== null) this.lead();
  }

  /** Lets the camera drive along again after somebody has looked elsewhere. */
  lead() {
    this.leading = this.following !== null;
    this.framed = null;
    this.pace = 2.2;
    this.goal = null;
    this.drift = 0;
    this.remember(() => this.lead());
  }

  /** Moves so that all of these junctions are in view. */
  frameJunctions(junctions: number[]) {
    if (!junctions.length) return;
    const box = new THREE.Box3();
    for (const j of junctions) box.expandByPoint(this.spot(j));
    const [middle, size] = [box.getCenter(new THREE.Vector3()), box.getSize(new THREE.Vector3())];
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const [left, bottom] = this.padding;
    // The names of the places stand above their pins, so there has to be more room at the top.
    const [above, around] = [64, 26];
    const free = { x: Math.max(120, width - left - 124), y: Math.max(90, height - bottom - above - around) };
    const tilt = bottom > height * 0.4 ? 0.34 : 0.62;
    // How many units of the scene fit into the height of the screen, for each unit of distance.
    const reach = 2 * Math.tan((this.camera.fov * Math.PI) / 360);
    const distance = Math.max(80, Math.min(1500, Math.max(((size.x / free.x) * height) / reach, ((size.z * Math.cos(tilt)) / free.y) * height / reach) * 1.2));
    // Moves the middle up a little, by a part of what the names need.
    const lift = (((above - around) / 5) * reach * distance) / height / Math.cos(tilt);
    this.fly({ x: middle.x, z: middle.z - lift, distance, tilt, turn: 0 }, 2.4);
    this.framed = junctions;
    this.remember(() => this.frameJunctions(junctions));
  }

  overview() {
    this.fly({ x: 0, z: 18, distance: Math.min(740, 560 / Math.min(1, this.camera.aspect * 0.75)), tilt: 0.66, turn: 0 }, 1.8);
  }

  /** How much of the screen is covered by panels at the left and at the bottom. */
  setPadding(left: number, bottom: number) {
    if (this.padding[0] === left && this.padding[1] === bottom) return;
    this.padding = [left, bottom];
    this.frameCamera();
    // A panel that grows would otherwise cover what we wanted to show.
    if (this.framed) this.frameJunctions(this.framed);
  }

  private pick(event: PointerEvent) {
    if (!this.options.onPick) return;
    const box = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, -((event.clientY - box.top) / box.height) * 2 + 1), this.camera);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!hit) return;
    const { width, height } = this.city.drawing;
    const [x, y] = [hit.x / SCALE + width / 2, hit.z / SCALE + height / 2];
    if (x < -900 || y < -900 || x > width + 900 || y > height + 900) return;
    this.ringList.push({ x: hit.x, z: hit.z, since: performance.now(), color: new THREE.Color(look.COLOR.pearl), size: 5 });
    this.options.onPick({ junction: this.city.nearestJunction(x, y), street: this.city.nearestStreet(x, y) });
  }

  private frameCamera() {
    const { clientWidth: width, clientHeight: height } = this.canvas.parentElement!;
    if (!width || !height) return;
    this.camera.aspect = width / height;
    const [left, bottom] = this.padding;
    this.camera.setViewOffset(width, height, -left / 2, bottom / 2, width, height);
    this.camera.updateProjectionMatrix();
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas.parentElement!;
    if (!width || !height) return;
    this.renderer.setPixelRatio(this.sharpness);
    this.renderer.setSize(width, height, false);
    this.composer?.setPixelRatio(this.sharpness);
    this.composer?.setSize(width, height);
    // The glow is soft anyway, so half the resolution is enough for it.
    this.bloom?.setSize((width * this.sharpness) / 2, (height * this.sharpness) / 2);
    this.frameCamera();
  }

  // ---------- every frame ----------

  private loop = () => {
    this.frame = requestAnimationFrame(this.loop);
    const now = performance.now();
    const passed = now - this.before;
    const seconds = Math.min(0.1, passed / 1000);
    this.before = now;
    const { still } = this.options;
    if (!still) {
      look.uniforms.time.value += seconds;
      look.uniforms.rise.value = Math.min(1, (now - this.born) / 3600);
      this.moveTrains(seconds);
      this.bridge?.(look.uniforms.time.value);
    }
    // From far above, the haze would swallow everything.
    const far = this.camera.position.distanceTo(this.controls.target);
    look.uniforms.fogNear.value = Math.max(330, far * 1.02);
    look.uniforms.fogFar.value = Math.max(980, far * 2.1);
    this.moveCars();
    this.moveEffects(now, seconds);
    this.moveCamera(seconds);
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.placeLabels();
    this.watchSpeed(passed);
  };

  /** Gives up beauty for smoothness on devices that need it: first the glow, then sharpness. */
  private watchSpeed(passed: number) {
    if (document.hidden || passed > 1000 || performance.now() - this.born < 2500) return;
    this.slowness.push(passed);
    if (this.slowness.length < 30) return;
    const middle = this.slowness.sort((a, b) => a - b)[15];
    this.slowness = [];
    if (middle < 34 || this.sharpness === 1) return;
    remember.set(++this.modesty);
    if (this.composer) {
      this.composer.dispose();
      this.composer = this.bloom = null;
    } else {
      this.sharpness = Math.max(1, this.sharpness - 0.35);
      this.resize();
    }
  }

  private moveTrains(seconds: number) {
    for (const train of this.trains) {
      const total = train.lengths[train.lengths.length - 1];
      train.at += train.way * seconds * 13;
      if (train.at > total - 6 || train.at < 6) train.way = train.at < 6 ? 1 : -1;
      train.mesh.children.forEach((wagon, i) => {
        const { x, z, angle } = along(train.line, train.lengths, train.at + (i - 1) * 2.65);
        wagon.position.set(x, 0, z);
        wagon.rotation.y = -angle;
      });
    }
  }

  private moveCars() {
    const now = performance.now();
    const paints = { [FREE]: new THREE.Color(look.COLOR.aqua), [TO_PICKUP]: new THREE.Color(look.COLOR.amber), [RIDING]: new THREE.Color(look.COLOR.rose) };
    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const size = new THREE.Vector3();
    const position = new THREE.Vector3();
    // From far above, true sizes would be dots.
    const far = Math.max(1, Math.min(3.2, this.camera.position.distanceTo(this.controls.target) / 110));
    let [autos, cabs, all] = [0, 0, 0];
    for (const car of this.cars.values()) {
      const share = Math.min(1.15, (now - car.since) / this.frameGap);
      car.shownX = car.fromX + (car.x - car.fromX) * share;
      car.shownY = car.fromY + (car.y - car.fromY) * share;
      const difference = Math.atan2(Math.sin(car.heading - car.fromHeading), Math.cos(car.heading - car.fromHeading));
      car.shownHeading = car.fromHeading + difference * Math.min(1, share * 1.6);
      if (all >= MOST_CARS) continue;
      const mine = car.id === this.following;
      const scale = 2 * far * (mine ? 1.7 : 1);
      // Traffic keeps to the left.
      const side = 9 + far * 3.5;
      position.set(this.X(car.shownX + Math.sin(car.shownHeading) * side), 0.3, this.Z(car.shownY - Math.cos(car.shownHeading) * side));
      turn.setFromAxisAngle(up, -car.shownHeading);
      const paint = paints[car.state as 0 | 1 | 2];
      matrix.compose(position, turn, size.setScalar(scale));
      const mesh = car.cab ? this.cabs : this.autos;
      const i = car.cab ? cabs++ : autos++;
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, paint);
      // The faster, the longer.
      const length = scale * (1.1 + Math.min(1, car.speed / 160) * 3.4);
      position.y = 0.36;
      matrix.compose(position, turn, size.set(length, 1, scale * 0.62));
      this.trails.setMatrixAt(all, matrix);
      this.trails.setColorAt(all++, paint);
    }
    for (const [mesh, count] of [[this.autos, autos], [this.cabs, cabs], [this.trails, all]] as const) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor!.needsUpdate = true;
    }
  }

  private moveEffects(now: number, seconds: number) {
    this.ringList = this.ringList.filter((ring) => now - ring.since < RING_SECONDS * 1000);
    const matrix = new THREE.Matrix4();
    let i = 0;
    for (const ring of this.ringList) {
      const share = (now - ring.since) / 1000 / RING_SECONDS;
      if (share < 0 || i >= MOST_RINGS) continue;
      const size = 0.6 + (1 - (1 - share) ** 3) * ring.size;
      this.rings.setMatrixAt(i, matrix.makeScale(size, 1, size).setPosition(ring.x, 0.6, ring.z));
      this.rings.setColorAt(i++, ring.color.clone().multiplyScalar((1 - share) ** 1.5));
    }
    this.rings.count = i;
    this.rings.instanceMatrix.needsUpdate = true;
    this.rings.instanceColor!.needsUpdate = true;

    this.sparkList = this.sparkList.filter((spark) => now - spark.since < 1900).slice(-MOST_SPARKS);
    const [places, colors] = [this.sparks.geometry.getAttribute("position"), this.sparks.geometry.getAttribute("color")];
    this.sparkList.forEach((spark, n) => {
      const age = (now - spark.since) / 1900;
      if (age > 0) {
        spark.vy -= seconds * 11;
        for (const axis of ["x", "y", "z"] as const) {
          spark[`v${axis}`] *= 1 - seconds * 1.1;
          spark[axis] += spark[`v${axis}`] * seconds;
        }
      }
      const shine = age < 0 ? 0 : (1 - age) ** 1.4 * 1.6;
      places.setXYZ(n, spark.x, spark.y, spark.z);
      colors.setXYZ(n, spark.color.r * shine, spark.color.g * shine, spark.color.b * shine);
    });
    this.sparks.geometry.setDrawRange(0, this.sparkList.length);
    places.needsUpdate = colors.needsUpdate = true;

    if (this.route) {
      this.routeDrawn = Math.min(1, this.routeDrawn + seconds / 1.25);
      this.route.material.uniforms.drawn.value = 1 - (1 - this.routeDrawn) ** 2;
    }
    if (this.radar.visible) {
      const size = Math.max(70, this.camera.position.distanceTo(this.controls.target) * 0.42);
      this.radar.scale.set(size, 1, size);
    }
    if (this.rain.visible) this.rain.position.set(this.controls.target.x, -((now / 5) % 65), this.controls.target.z);
    const distance = this.camera.position.distanceTo(this.controls.target);
    for (const pin of this.pins.children) {
      // Falls from the sky and stops with a small bounce.
      const t = this.options.still ? 1 : Math.min(1, (now - pin.userData.since) / 700);
      const fall = Math.abs(Math.cos(t * Math.PI * 1.5)) * (1 - t) ** 1.6;
      const size = Math.max(0.55, Math.min(2.6, distance / 150));
      pin.scale.setScalar(size);
      pin.position.y = fall * 60;
      pin.children[0].rotation.y = now / 900;
    }
    this.pinLabels.forEach((label) => (label.at.y = 11 * Math.max(0.55, Math.min(2.6, distance / 150))));
  }

  private moveCamera(seconds: number) {
    const car = this.following === null || !this.leading ? null : this.cars.get(this.following);
    if (car) {
      // Drives behind the car, a little above the roofs.
      this.goal = { x: this.X(car.shownX), z: this.Z(car.shownY), distance: 74, tilt: 0.96, turn: Math.atan2(-Math.cos(car.shownHeading), -Math.sin(car.shownHeading)) };
    }
    if (this.goal) {
      const now = this.angles();
      const share = this.options.still ? 1 : 1 - Math.exp(-seconds * this.pace);
      const slow = this.options.still ? 1 : 1 - Math.exp(-seconds * this.pace * (car ? 0.35 : 0.8));
      const difference = Math.atan2(Math.sin(this.goal.turn - now.turn), Math.cos(this.goal.turn - now.turn));
      this.place({
        x: now.x + (this.goal.x - now.x) * share, z: now.z + (this.goal.z - now.z) * share,
        distance: now.distance * (this.goal.distance / now.distance) ** slow, tilt: now.tilt + (this.goal.tilt - now.tilt) * slow, turn: now.turn + difference * slow,
      });
      if (this.drift) this.goal.turn += this.drift * seconds;
      else if (!car && Math.abs(now.distance / this.goal.distance - 1) < 0.002 && Math.abs(difference) < 0.002 && Math.hypot(this.goal.x - now.x, this.goal.z - now.z) < 0.05) this.goal = null;
      this.camera.lookAt(this.controls.target);
      if (this.goal) return;
    }
    if (this.controls.enabled) this.controls.update();
    this.controls.target.y = 0;
    if (this.controls.enabled && this.touched) this.restrain(seconds);
  }

  /** Whatever fingers do, the city keeps filling the screen: gently brings the camera back if it went too far. */
  private restrain(seconds: number) {
    const ease = this.options.still ? 1 : 1 - Math.exp(-seconds * 12);
    const now = this.angles();
    // Close to the ground you may look ahead, from far above only down.
    const height = Math.max(0, Math.min(1, Math.log(now.distance / 80) / Math.log(5)));
    const flattest = 1.25 - 0.55 * height;
    if (now.tilt > flattest) now.tilt += (flattest - now.tilt) * ease;

    const { clientWidth, clientHeight } = this.canvas;
    const [left, bottom] = this.padding;
    const [west, east, north, south] = [this.X(0), this.X(this.city.drawing.width), this.Z(0), this.Z(this.city.drawing.height)];
    const seen = { west: Infinity, east: -Infinity, north: Infinity, south: -Infinity };
    for (const x of [(2 * left) / clientWidth - 1, 1]) for (const y of [(2 * bottom) / clientHeight - 1, 1]) {
      const ray = new THREE.Vector3(x, y, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
      // Near the horizon only what is not too far away counts.
      const reach = Math.min(ray.y < 0 ? this.camera.position.y / -ray.y : Infinity, now.distance * 1.9);
      const [atX, atZ] = [this.camera.position.x + ray.x * reach, this.camera.position.z + ray.z * reach];
      seen.west = Math.min(seen.west, atX); seen.east = Math.max(seen.east, atX);
      seen.north = Math.min(seen.north, atZ); seen.south = Math.max(seen.south, atZ);
    }
    const spare = -2;
    const share = Math.min((east - west + 2 * spare) / (seen.east - seen.west), (south - north + 2 * spare) / (seen.south - seen.north));
    if (share < 1) now.distance *= 1 + (share - 1) * ease;
    const back = (low: number, high: number, from: number, to: number) =>
      high - low > to - from + 2 * spare ? (from + to - low - high) / 2 : low < from - spare ? from - spare - low : high > to + spare ? to + spare - high : 0;
    now.x += back(seen.west, seen.east, west, east) * ease;
    now.z += back(seen.north, seen.south, north, south) * ease;
    this.place(now);
    this.camera.lookAt(this.controls.target);
  }

  private placeLabels() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const point = new THREE.Vector3();
    const distance = this.camera.position.distanceTo(this.controls.target);
    const car = this.following === null || !this.followLabel.textContent ? null : this.cars.get(this.following);
    if (!car) this.followLabel.style.opacity = "0";
    const mine: Label[] = car ? [{ element: this.followLabel, at: new THREE.Vector3(this.X(car.shownX), 2.4 + distance / 60, this.Z(car.shownY)), far: Infinity }] : [];
    // Important labels take their place first, and later ones give way.
    const taken: { x: number; y: number; w: number }[] = [];
    for (const label of [...mine, ...this.pinLabels, ...this.labels]) {
      point.copy(label.at).project(this.camera);
      const [x, y] = [((point.x + 1) / 2) * width, ((1 - point.y) / 2) * height];
      const away = this.camera.position.distanceTo(label.at);
      const optional = label.close !== undefined;
      let shown = point.z < 1 && x > -60 && x < width + 60 && y > (optional ? this.clearTop + 24 : 0) && y < height + 30 && (!optional || (away < label.far && distance > label.close!));
      const w = Math.max(60, (label.element.textContent?.length ?? 0) * 8.4);
      if (shown && optional && taken.some((other) => Math.abs(other.x - x) < (other.w + w) / 2 && Math.abs(other.y - y) < 27)) shown = false;
      label.element.style.opacity = shown ? "1" : "0";
      if (!shown) continue;
      taken.push({ x, y, w });
      label.element.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    }
  }
}

/** The point that is this far along a line, and the direction there. */
function along(line: [number, number][], lengths: number[], at: number) {
  let i = 1;
  while (i < line.length - 1 && lengths[i] < at) i++;
  const t = Math.max(0, Math.min(1, (at - lengths[i - 1]) / Math.max(0.001, lengths[i] - lengths[i - 1])));
  const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
  return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, angle: Math.atan2(bz - az, bx - ax) };
}

function softDot() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 32;
  const pen = canvas.getContext("2d")!;
  const gradient = pen.createRadialGradient(16, 16, 0, 16, 16, 16);
  gradient.addColorStop(0, "#fff");
  gradient.addColorStop(0.3, "#ffffffb0");
  gradient.addColorStop(1, "#fff0");
  pen.fillStyle = gradient;
  pen.fillRect(0, 0, 32, 32);
  return new THREE.CanvasTexture(canvas);
}

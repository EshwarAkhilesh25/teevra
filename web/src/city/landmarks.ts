import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { painted } from "./look";

/*
 * Small models of the buildings that everybody in Hyderabad knows. They are several times larger
 * than life, so that you can find your way by them, and simplified to what makes them recognisable.
 */

const GOLD = 0xffc46b, STONE = 0xc98a5a, MARBLE = 0xffeedd, PINK = 0xff9f9a, GLASS = 0x5fa8ff, DARK = 0x1c1f4f;

/** Paints a shape: bright at the foot, where the lamps are, and darker towards the top. */
function paint(geometry: THREE.BufferGeometry, hue: number, glow = 1) {
  const shape = geometry.index ? geometry.toNonIndexed() : geometry;
  shape.computeVertexNormals();
  shape.computeBoundingBox();
  const { min, max } = shape.boundingBox!;
  const [position, normal] = [shape.getAttribute("position"), shape.getAttribute("normal")];
  const color = new THREE.Color(hue);
  const colors: number[] = [];
  for (let i = 0; i < position.count; i++) {
    const height = (position.getY(i) - min.y) / Math.max(0.01, max.y - min.y);
    const side = 0.78 + 0.22 * normal.getX(i) * -0.8 + 0.12 * normal.getZ(i);
    const light = glow * side * (1.12 - 0.5 * height);
    colors.push(color.r * light, color.g * light, color.b * light);
  }
  const plain = new THREE.BufferGeometry();
  plain.setAttribute("position", position);
  plain.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return plain;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, hue: number, glow = 1) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z), hue, glow);
const round = (top: number, bottom: number, h: number, x: number, y: number, z: number, hue: number, sides = 16, glow = 1) => paint(new THREE.CylinderGeometry(top, bottom, h, sides).translate(x, y + h / 2, z), hue, glow);
const dome = (r: number, x: number, y: number, z: number, hue: number, tall = 1, glow = 1) => paint(new THREE.SphereGeometry(r, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, tall, 1).translate(x, y, z), hue, glow);

/** A wall with pointed arches cut out of it. */
function arches(width: number, height: number, thick: number, count: number, open: number, top: number, hue: number) {
  const wall = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(width / 2, height), new THREE.Vector2(-width / 2, height)]);
  for (let i = 0; i < count; i++) {
    const x = (i + 0.5) * (width / count) - width / 2;
    const half = (width / count) * open * 0.5;
    const hole = new THREE.Path();
    hole.moveTo(x - half, 0.02);
    hole.lineTo(x - half, top * 0.62);
    hole.quadraticCurveTo(x - half, top * 0.88, x, top);
    hole.quadraticCurveTo(x + half, top * 0.88, x + half, top * 0.62);
    hole.lineTo(x + half, 0.02);
    wall.holes.push(hole);
  }
  return paint(new THREE.ExtrudeGeometry(wall, { depth: thick, bevelEnabled: false, curveSegments: 8 }).translate(0, 0, -thick / 2), hue);
}

function charminar() {
  const parts: THREE.BufferGeometry[] = [];
  for (let side = 0; side < 4; side++) {
    const turn = (geometry: THREE.BufferGeometry) => geometry.rotateY((side * Math.PI) / 2);
    parts.push(turn(arches(4.6, 4.7, 0.5, 1, 0.62, 3.9, GOLD).translate(0, 0, 2.3)));
    parts.push(turn(arches(4.4, 0.95, 0.35, 7, 0.6, 0.8, GOLD).translate(0, 4.9, 2.2)));
    parts.push(turn(arches(3.9, 0.8, 0.3, 5, 0.6, 0.68, GOLD).translate(0, 5.95, 1.9)));
    const [x, z] = [side % 3 ? 2.35 : -2.35, side < 2 ? 2.35 : -2.35];
    parts.push(round(0.42, 0.58, 9.6, x, 0, z, GOLD, 14));
    for (const [y, r] of [[4.7, 0.82], [6.8, 0.72], [8.5, 0.64]]) parts.push(round(r, r * 0.72, 0.28, x, y, z, MARBLE, 14, 1.15));
    parts.push(dome(0.5, x, 9.6, z, MARBLE, 1.5, 1.2), round(0.02, 0.08, 0.9, x, 10.3, z, GOLD, 6, 1.4));
  }
  parts.push(box(5.1, 0.2, 5.1, 0, 4.7, 0, MARBLE), box(4.4, 0.16, 4.4, 0, 5.85, 0, MARBLE), box(1.5, 0.9, 1.5, 0, 6.6, 0, GOLD), dome(0.8, 0, 7.5, 0, MARBLE, 1.1));
  return parts;
}

function golconda() {
  const parts = [round(4, 13, 3.4, 0, 0, 0, 0x5a4a5c, 22, 0.75), round(2.4, 4.4, 2.2, 0, 3.4, 0, 0x74584f, 14, 0.85)];
  for (const [radius, y, towers] of [[12, 0.4, 14], [6.6, 2.1, 9]]) {
    parts.push(paint(new THREE.CylinderGeometry(radius, radius, 1.6, towers * 3, 1, true).translate(0, y + 0.8, 0), STONE));
    for (let i = 0; i < towers; i++) {
      const angle = (i / towers) * Math.PI * 2;
      parts.push(round(0.75, 0.95, 2.3, Math.cos(angle) * radius, y, Math.sin(angle) * radius, STONE, 10, 1.1));
    }
  }
  parts.push(box(3, 1.5, 2.2, 0, 5.5, 0, GOLD), arches(3, 1.1, 0.3, 3, 0.62, 0.9, GOLD).translate(0, 7, 1), arches(3, 1.1, 0.3, 3, 0.62, 0.9, GOLD).translate(0, 7, -1), box(3.2, 0.15, 2.4, 0, 8.1, 0, MARBLE));
  return parts;
}

function cyberTowers() {
  const parts: THREE.BufferGeometry[] = [];
  for (let floor = 0; floor < 11; floor++) {
    parts.push(round(3.3, 3.3, 0.62, 0, floor * 0.9, 0, floor % 2 ? 0x3f86ff : 0x8fd0ff, 34, 1.15), round(3.42, 3.42, 0.26, 0, floor * 0.9 + 0.62, 0, 0xe8eeff, 34, 0.8));
  }
  parts.push(round(2.1, 2.5, 1.3, 0, 9.9, 0, 0xe8eeff, 26), round(0.05, 0.1, 2.6, 0, 11.2, 0, 0xff5a7a, 6, 1.6));
  for (const [x, z, h] of [[6.4, 3, 12], [-6, 4.2, 9.5], [5, -5.6, 14], [-5.4, -5, 8]]) parts.push(box(2.6, h, 2.6, x, 0, z, GLASS, 0.85), box(2.75, 0.3, 2.75, x, h, z, 0xe8eeff));
  return parts;
}

function mandir() {
  const parts = [round(4.6, 5.8, 1.6, 0, 0, 0, 0x7d6c86, 18), box(4.6, 1.1, 4, 0, 1.6, 0, MARBLE)];
  for (const [x, w, h] of [[0, 1.9, 6.4], [-1.9, 1.1, 3.4], [1.9, 1.1, 3.4]]) {
    for (let step = 0; step < 7; step++) parts.push(box(w * (1 - step * 0.115), h / 7, w * (1 - step * 0.115), x, 2.7 + (step * h) / 7, 0, MARBLE, 1.1));
    parts.push(dome(w * 0.22, x, 2.7 + h, 0, GOLD, 1.6, 1.3));
  }
  return parts;
}

function buddha() {
  // The statue on the rock in the middle of Hussain Sagar.
  return [round(3, 3.6, 0.9, 0, 0, 0, 0x8b7a92, 24), round(1.5, 2, 1.1, 0, 0.9, 0, GOLD, 18), round(1.05, 1.25, 4.4, 0, 2, 0, MARBLE, 18, 1.15), paint(new THREE.SphereGeometry(1.12, 16, 12).scale(1, 0.75, 0.8).translate(0, 6.3, 0), MARBLE), round(0.36, 0.42, 0.6, 0, 6.9, 0, MARBLE), paint(new THREE.SphereGeometry(0.66, 16, 12).scale(1, 1.2, 1).translate(0, 8.1, 0), MARBLE, 1.2), dome(0.26, 0, 8.75, 0, MARBLE, 1.2, 1.2)];
}

function palace() {
  const parts = [box(13, 0.6, 5, 0, 0, 0, MARBLE), box(11.5, 2.6, 3, 0, 0.6, -0.4, MARBLE, 1.05), box(12, 0.3, 3.6, 0, 3.2, -0.4, GOLD), box(3.6, 1.2, 2.4, 0, 3.5, -0.4, MARBLE)];
  for (let i = 0; i < 12; i++) parts.push(round(0.17, 0.2, 2.6, -5.5 + i, 0.6, 1.5, 0xffffff, 8, 1.2));
  parts.push(paint(new THREE.ConeGeometry(2.4, 1.2, 4).rotateY(Math.PI / 4).scale(1, 1, 0.6).translate(0, 5.3, -0.4), GOLD));
  for (const x of [-7.6, 7.6]) parts.push(box(3, 2.2, 5.5, x, 0, 0, MARBLE), dome(1.1, x, 2.2, 0, 0xffd9b8, 0.8));
  return parts;
}

function college() {
  const parts = [box(14, 3.2, 3.2, 0, 0, 0, PINK, 0.95), arches(4.4, 5.4, 3.8, 1, 0.64, 4.6, PINK), box(4.8, 0.4, 4.2, 0, 5.4, 0, MARBLE)];
  for (const x of [-7, 7]) parts.push(round(1.4, 1.5, 4.2, x, 0, 0, PINK, 14), round(1.55, 1.55, 0.3, x, 4.2, 0, MARBLE, 14));
  for (let i = 0; i < 8; i++) parts.push(box(0.55, 1.9, 0.2, (i < 4 ? -6 : 2.7) + (i % 4) * 1.1, 0.6, 1.65, GOLD, 1.5));
  return parts;
}

function station(hue: number) {
  const parts = [box(12, 2.4, 3.6, 0, 0, 0, hue), box(3.2, 4.2, 4, 0, 0, 0, hue, 1.1), dome(1.5, 0, 4.2, 0, MARBLE, 0.9), arches(12, 2, 0.4, 9, 0.6, 1.6, MARBLE).translate(0, 0, 2.1)];
  for (const x of [-5.4, 5.4]) parts.push(box(1.7, 3.6, 3.9, x, 0, 0, hue), dome(0.8, x, 3.6, 0, MARBLE));
  parts.push(paint(new THREE.CircleGeometry(0.62, 20).translate(0, 3.1, 2.05), 0xffffff, 1.7));
  return parts;
}

function stadium() {
  const parts = [paint(new THREE.CylinderGeometry(6.4, 4.8, 1.9, 40, 1, true).translate(0, 0.95, 0), 0x9fb4ff), paint(new THREE.RingGeometry(4.7, 6.4, 40).rotateX(-Math.PI / 2).translate(0, 1.7, 0), 0x6f7fd8), paint(new THREE.CircleGeometry(4.8, 40).rotateX(-Math.PI / 2).translate(0, 0.25, 0), 0x3fb27a, 0.9)];
  for (let i = 0; i < 4; i++) {
    const [x, z] = [Math.cos(i * 1.571 + 0.785) * 7, Math.sin(i * 1.571 + 0.785) * 7];
    parts.push(round(0.1, 0.16, 6, x, 0, z, 0x8b93c9, 6), box(1.3, 0.8, 0.4, x, 6, z, 0xffffff, 2.2));
  }
  return parts;
}

function tombs() {
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, z, s] of [[0, 0, 1], [6, 2.4, 0.66], [-5.4, 3.2, 0.58], [2.4, -5.6, 0.5]]) {
    parts.push(box(4 * s, 2.4 * s, 4 * s, x, 0, z, STONE, 1.1), box(4.3 * s, 0.25 * s, 4.3 * s, x, 2.4 * s, z, MARBLE), round(1.35 * s, 1.35 * s, 0.7 * s, x, 2.6 * s, z, STONE), paint(new THREE.SphereGeometry(1.75 * s, 18, 14, 0, Math.PI * 2, 0, 2).translate(x, 4.4 * s, z), MARBLE));
  }
  return parts;
}

const museum = () => [box(9, 2.6, 3.4, 0, 0, 0, MARBLE), dome(1.7, 0, 2.6, 0, 0xffd9b8), dome(0.9, -3.4, 2.6, 0, 0xffd9b8), dome(0.9, 3.4, 2.6, 0, 0xffd9b8), arches(9, 2.1, 0.3, 9, 0.6, 1.7, GOLD).translate(0, 0, 1.9)];
/** Everywhere else, a slim column of light marks the place. */
const marker = (hue: number) => [round(0.9, 1.1, 0.5, 0, 0, 0, DARK, 6, 2), round(0.16, 0.24, 4.2, 0, 0.5, 0, hue, 6, 1.3), paint(new THREE.OctahedronGeometry(0.62).scale(1, 1.4, 1).translate(0, 5.3, 0), hue, 1.7)];

const MODELS: Record<string, () => THREE.BufferGeometry[]> = {
  Charminar: charminar, "Golconda Fort": golconda, "Cyber Towers": cyberTowers, "Birla Mandir": mandir, "Falaknuma Palace": palace, "Osmania University": college, "Secunderabad Station": () => station(0xffb08a),
  "Nampally Station": () => station(0xff8f8f), "Uppal Stadium": stadium, "Gachibowli Stadium": stadium, "Qutb Shahi Tombs": tombs, "Salar Jung Museum": museum,
};
const MARKS: Record<string, number> = { market: 0xffb53d, work: 0x6fb2ff, hospital: 0xff6f7f, station: 0x4fe0cf, school: 0xc99bff, sight: 0xffe2b0 };
/** The space that the houses leave free, in units of the scene. */
export const FREE_SPACE: Record<string, number> = { Charminar: 6.5, "Golconda Fort": 15, "Cyber Towers": 10, "Birla Mandir": 7, "Falaknuma Palace": 11, "Osmania University": 10, "Secunderabad Station": 9, "Nampally Station": 9, "Uppal Stadium": 10, "Gachibowli Stadium": 10, "Qutb Shahi Tombs": 9, "Salar Jung Museum": 7 };

export type Spot = { name: string; sort: string; x: number; z: number };

export function buildLandmarks(spots: Spot[], statue: { x: number; z: number }) {
  const parts: THREE.BufferGeometry[] = buddha().map((part) => part.scale(1.25, 1.25, 1.25).translate(statue.x, 0, statue.z));
  for (const spot of spots) {
    if (spot.name === "Cable Bridge") continue;
    for (const part of (MODELS[spot.name] ?? (() => marker(MARKS[spot.sort])))()) parts.push(part.translate(spot.x, 0.1, spot.z));
  }
  return new THREE.Mesh(mergeGeometries(parts), painted());
}

/** Two towers and their fans of cables. The cables slowly change their colour, as they do at night. */
export function buildCableBridge(ax: number, az: number, bx: number, bz: number) {
  const bridge = new THREE.Group();
  const length = Math.hypot(bx - ax, bz - az);
  const parts = [box(length * 1.06, 0.35, 2.6, 0, 0.9, 0, 0xcfd3ff)];
  const cables: number[] = [];
  const shares: number[] = [];
  for (const x of [-length * 0.24, length * 0.24]) {
    for (const z of [-1.35, 1.35]) parts.push(box(0.42, 9.6, 0.42, x, 0, z, 0xffffff, 1.1));
    parts.push(box(0.42, 0.4, 3, x, 6.6, 0, 0xffffff), box(0.42, 0.4, 3, x, 9.2, 0, 0xffffff));
    for (let i = 1; i <= 9; i++) {
      for (const way of [-1, 1]) {
        for (const z of [-1.3, 1.3]) {
          cables.push(x, 9.5 - i * 0.12, z, x + way * i * length * 0.0265, 1.25, z);
          shares.push(i / 9, i / 9 + 0.3);
        }
      }
    }
  }
  bridge.add(new THREE.Mesh(mergeGeometries(parts), painted()));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(cables, 3));
  geometry.setAttribute("share", new THREE.Float32BufferAttribute(shares, 1));
  const paintwork = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: "attribute float share; varying float s; void main() { s = share; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float time; varying float s; void main() { float t = 0.5 + 0.5 * sin(time * 0.5 + s * 4.0); vec3 c = mix(vec3(1.0, 0.3, 0.55), vec3(0.25, 0.9, 1.0), t); gl_FragColor = vec4(c * 0.6, 1.0); #include <colorspace_fragment>\n }".replace("#include", "\n#include"),
  });
  bridge.add(new THREE.LineSegments(geometry, paintwork));
  bridge.position.set((ax + bx) / 2, 0, (az + bz) / 2);
  bridge.rotation.y = -Math.atan2(bz - az, bx - ax);
  return { bridge, tick: (time: number) => { paintwork.uniforms.time.value = time; } };
}

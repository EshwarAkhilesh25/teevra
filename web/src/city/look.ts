import * as THREE from "three";

/** Hyderabad after a monsoon shower: dark blue, wet and full of lights. */
export const COLOR = {
  sky: 0x080c24, haze: 0x2a1f52, ground: 0x0d1233, street: 0x222a5c, avenue: 0x3a3f7e, bridge: 0x6a5f9a, water: 0x0a2348, park: 0x12403f, tree: 0x1f6a58,
  buildings: [0x1d2458, 0x242a66, 0x2d2b6b, 0x1a2a5e, 0x352c6e, 0x202050], pearl: 0xfff0d8, amber: 0xffb53d, rose: 0xff4f8b, aqua: 0x3fe3d6, warning: 0xff5a48,
  zones: [0x6f8cff, 0xffa63d, 0x2fd6a3, 0xe07bff, 0x9aa0c8],
} as const;

/** Shared by all materials, so that one change per frame reaches everything. */
export const uniforms = {
  time: { value: 0 },
  /** How far the wave that raises the buildings has come, from 0 to 1. */
  rise: { value: 0 },
  wet: { value: 0.35 },
  fogColor: { value: new THREE.Color(0x15123c) },
  fogNear: { value: 330 },
  fogFar: { value: 980 },
};

const FOG = "uniform vec3 fogColor; uniform float fogNear; uniform float fogFar; varying float away; vec3 hazy(vec3 c) { return mix(clamp(c, 0.0, 4.0), fogColor, smoothstep(fogNear, fogFar, away)); }";
const END = "\n#include <colorspace_fragment>\n";
const NOISE = `
  float chance(vec2 p) { return fract(sin(dot(p, vec2(41.31, 289.17))) * 43758.545); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(chance(i), chance(i + vec2(1, 0)), f.x), mix(chance(i + vec2(0, 1)), chance(i + vec2(1, 1)), f.x), f.y); }`;

const make = (vertexShader: string, fragmentShader: string, more: Record<string, THREE.IUniform> = {}, options: THREE.ShaderMaterialParameters = {}) =>
  new THREE.ShaderMaterial({ uniforms: { ...uniforms, ...more }, vertexShader, fragmentShader: `${FOG}\n${NOISE}\n${fragmentShader}`, ...options });

const FLAT_VERTEX = "varying vec2 at; varying vec3 spot; varying float away; void main() { at = uv; spot = (modelMatrix * vec4(position, 1.0)).xyz; vec4 seen = viewMatrix * vec4(spot, 1.0); away = -seen.z; gl_Position = projectionMatrix * seen; }";
const color = (value: number) => ({ value: new THREE.Color(value) });

export const ground = () => make(FLAT_VERTEX, `uniform vec3 base; varying vec3 spot; varying vec2 at;
  void main() { float patches = noise(spot.xz * 0.06) * 0.5 + noise(spot.xz * 0.3) * 0.2; gl_FragColor = vec4(hazy(base * (0.75 + patches)), 1.0); ${END} }`, { base: color(COLOR.ground) });

/** A road with its own quiet traffic: white lights coming, red lights going. */
export const road = (base: number, lights: number) => make(FLAT_VERTEX, `uniform vec3 base; uniform float lights; uniform float time; uniform float wet; varying vec3 spot; varying vec2 at;
  void main() {
    vec3 c = base * (0.85 + wet * 0.6 * noise(spot.xz * vec2(1.4, 0.5)));
    float side = step(0.5, at.y);
    float lane = smoothstep(0.17, 0.02, abs(abs(at.y - 0.5) - 0.27));
    float run = at.x * 0.55 + (side * 2.0 - 1.0) * time * 0.75;
    float glow = pow(fract(run), 7.0) * step(0.42, chance(vec2(floor(run), side)));
    c += mix(vec3(1.0, 0.86, 0.66), vec3(1.0, 0.16, 0.2), side) * lane * glow * lights;
    gl_FragColor = vec4(hazy(c), 1.0); ${END} }`, { base: color(base), lights: { value: lights } });

/** Dark water that carries the lights of the shore as long, trembling streaks. */
export const water = () => make(FLAT_VERTEX, `uniform vec3 base; uniform float time; varying vec3 spot; varying vec2 at;
  void main() {
    float ripple = noise(vec2(spot.x * 0.5 + time * 0.25, spot.z * 1.6 - time * 0.5));
    float streak = pow(noise(vec2(spot.x * 0.42 + ripple * 0.35, 3.0 + spot.z * 0.03)), 4.0);
    float tremble = smoothstep(0.35, 0.9, noise(vec2(spot.x * 0.9, spot.z * 1.9 + time * 0.9)));
    vec3 light = mix(vec3(1.0, 0.68, 0.3), vec3(1.0, 0.36, 0.56), step(0.62, noise(vec2(spot.x * 0.12, 9.0))));
    vec3 c = base * (0.7 + ripple * 0.7) + light * streak * tremble * 1.5 + vec3(0.35, 0.45, 0.8) * pow(ripple, 7.0);
    gl_FragColor = vec4(hazy(c), 1.0); ${END} }`, { base: color(COLOR.water) });

/** Houses with rows of windows. Some people are at home, and now and then somebody switches a light. */
export const houses = () => make(`varying vec3 wall; varying vec3 facing; varying float house; varying vec3 tint; varying float away; varying float up; uniform float rise;
  void main() {
    vec3 middle = instanceMatrix[3].xyz;
    vec3 size = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    float start = length(middle.xz - vec2(80.0, 150.0)) / 620.0 * 0.72;
    float t = clamp((rise - start) / 0.28, 0.0, 1.0);
    // A little too high at first, like something that springs up.
    float grown = t >= 1.0 ? 1.0 : 1.0 - pow(1.0 - t, 3.0) * cos(t * 7.0);
    vec3 p = position; p.y *= max(0.001, grown);
    wall = position * size; facing = normal; tint = instanceColor; house = middle.x * 7.13 + middle.z * 3.71; up = position.y;
    vec4 seen = viewMatrix * instanceMatrix * vec4(p, 1.0); away = -seen.z; gl_Position = projectionMatrix * seen; }`,
  `varying vec3 wall; varying vec3 facing; varying float house; varying vec3 tint; varying float up; uniform float time;
  void main() {
    float roof = step(0.5, facing.y);
    float moon = roof > 0.5 ? 1.05 : 0.62 + 0.3 * dot(facing, vec3(-0.7, 0.0, 0.55));
    vec3 c = tint * moon;
    // The streets shine onto the lower floors.
    c += (1.0 - roof) * vec3(1.0, 0.5, 0.22) * exp(-max(wall.y, 0.0) * 1.5) * 0.36;
    if (roof < 0.5) {
      vec2 place = vec2(abs(facing.x) > 0.5 ? wall.z : wall.x, wall.y) / vec2(0.62, 0.56);
      vec2 cell = floor(place), inside = fract(place);
      float edge = clamp(fwidth(place.x) + fwidth(place.y), 0.02, 0.4);
      float window = smoothstep(0.22 - edge, 0.22 + edge, inside.x) * smoothstep(0.78 + edge, 0.78 - edge, inside.x) * smoothstep(0.26 - edge, 0.26 + edge, inside.y) * smoothstep(0.78 + edge, 0.78 - edge, inside.y) * step(0.5, place.y);
      float who = chance(cell + house);
      float lit = step(0.56, chance(cell + house + floor(time * 0.07 + who * 9.0) * 1.7));
      float near = 1.0 - smoothstep(180.0, 430.0, away);
      vec3 lamp = who > 0.9 ? vec3(0.45, 0.85, 1.0) : who > 0.82 ? vec3(1.0, 0.42, 0.62) : vec3(1.0, 0.72, 0.36);
      c = mix(c, lamp * 1.25, window * lit * near * 0.92);
      c += vec3(1.0, 0.66, 0.34) * (1.0 - near) * 0.23 * step(0.4, chance(vec2(house, floor(place.y * 0.34))));
    }
    gl_FragColor = vec4(hazy(c), 1.0); ${END} }`);

export const trees = () => make(`varying float shade; varying float away; void main() { shade = 0.55 + 0.45 * normal.y; vec4 seen = viewMatrix * instanceMatrix * vec4(position, 1.0); away = -seen.z; gl_Position = projectionMatrix * seen; }`,
  `varying float shade; uniform vec3 base; void main() { gl_FragColor = vec4(hazy(base * shade), 1.0); ${END} }`, { base: color(COLOR.tree) });

/** For landmarks: colours are painted into the shape, as if lamps on the ground were shining up. */
export const painted = () => make(`varying vec3 paint; varying float away; uniform float rise; void main() { paint = color; vec3 p = position; vec4 seen = viewMatrix * modelMatrix * vec4(p, 1.0); away = -seen.z; gl_Position = projectionMatrix * seen; }`,
  `varying vec3 paint; void main() { gl_FragColor = vec4(mix(hazy(paint), paint, 0.35), 1.0); ${END} }`, {}, { vertexColors: true, side: THREE.DoubleSide });

/** The body of a car. White roof, dark windows, and paint that shows what the car is doing. */
export const cars = () => make(`attribute float part; varying float piece; varying vec3 paint; varying float shade; varying float away;
  void main() { piece = part; paint = instanceColor; shade = 0.72 + 0.28 * normal.y + 0.1 * normal.x; vec4 seen = viewMatrix * instanceMatrix * vec4(position, 1.0); away = -seen.z; gl_Position = projectionMatrix * seen; }`,
  `varying float piece; varying vec3 paint; varying float shade; void main() {
    vec3 c = piece < 0.5 ? vec3(0.03, 0.03, 0.09) : piece < 1.5 ? paint : piece < 2.5 ? mix(paint, vec3(1.0), 0.72) : piece < 3.5 ? vec3(1.6, 1.45, 1.15) : vec3(1.7, 0.12, 0.16);
    gl_FragColor = vec4(mix(hazy(c * shade), c * shade, 0.6), 1.0); ${END} }`);

/** The light around a car: a short beam in front and a long trail behind that shows its state. */
export const trails = () => make(`varying vec2 at; varying vec3 paint; varying float away; void main() { at = uv; paint = instanceColor; vec4 seen = viewMatrix * instanceMatrix * vec4(position, 1.0); away = -seen.z; gl_Position = projectionMatrix * seen; }`,
  `varying vec2 at; varying vec3 paint; void main() {
    float across = abs(at.y - 0.5) * 2.0;
    float car = 0.72;
    float behind = at.x < car ? pow(max(at.x, 0.0) / car, 2.4) * pow(clamp(1.0 - across, 0.0, 1.0), 1.6) : 0.0;
    float t = clamp((at.x - car) / (1.0 - car), 0.0, 1.0);
    float ahead = at.x >= car ? (1.0 - t) * smoothstep(0.25 + t * 0.75, 0.0, across) : 0.0;
    vec3 c = paint * behind * 1.5 + vec3(1.0, 0.86, 0.62) * ahead * 0.75;
    gl_FragColor = vec4(c * (1.0 - smoothstep(fogFar * 0.75, fogFar * 1.1, away)), 1.0); ${END} }`, {}, { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });

/** Draws itself from the pickup to the destination, then keeps sending a light along the way. */
export const route = (length: number) => make(FLAT_VERTEX, `uniform float drawn; uniform float length_; uniform float time; varying vec2 at; varying vec3 spot;
  void main() {
    float along = at.x / length_;
    if (along > drawn) discard;
    float across = abs(at.y - 0.5) * 2.0;
    float body = smoothstep(1.0, 0.72, across);
    float pulse = pow(fract((at.x * 2.4 - time * 24.0) / 40.0), 5.0);
    float head = drawn < 1.0 ? smoothstep(0.05, 0.0, drawn - along) : 0.0;
    vec3 c = mix(vec3(1.0, 0.6, 0.16), vec3(1.0, 0.3, 0.5), along) + vec3(1.0, 0.9, 0.75) * (pulse * 0.8 + head * 1.6);
    gl_FragColor = vec4(c * 0.62, body * 0.9); ${END} }`, { drawn: { value: 0 }, length_: { value: length } }, { transparent: true, depthTest: false, depthWrite: false });

/** Rings that run outwards, like a stone in water. */
export const radar = () => make(FLAT_VERTEX, `uniform vec3 base; uniform float time; varying vec2 at; varying vec3 spot;
  void main() {
    float d = length(at - 0.5) * 2.0;
    float ring = pow(fract(d * 2.0 - time * 0.55), 9.0) * (1.0 - smoothstep(0.55, 1.0, d));
    float turn = fract(atan(at.y - 0.5, at.x - 0.5) / 6.2832 + time * 0.22);
    float sweep = pow(turn, 6.0) * (1.0 - smoothstep(0.7, 1.0, d)) * 0.5;
    gl_FragColor = vec4(base * (ring * 1.6 + sweep), 1.0); ${END} }`, { base: color(COLOR.aqua) }, { blending: THREE.AdditiveBlending, transparent: true, depthTest: false, depthWrite: false });

/** Glowing glass, used for zones and for prices. Brighter at its edges and at its foot. */
export const glass = (strength: number) => make(`varying vec3 paint; varying float up; varying vec2 at; varying float away; void main() { paint = instanceColor; up = position.y; at = uv; vec4 seen = viewMatrix * instanceMatrix * vec4(position, 1.0); away = -seen.z; gl_Position = projectionMatrix * seen; }`,
  `varying vec3 paint; varying float up; varying vec2 at; uniform float strength; uniform float time; void main() { // Interpolation can go a little past one, and a power of less than nothing would spread as white light.
    float foot = pow(clamp(1.0 - up, 0.0, 1.0), 2.4); gl_FragColor = vec4(paint * strength * (foot + 0.05 + 0.04 * sin(time * 1.6 - up * 5.0)), 1.0); ${END} }`,
  { strength: { value: strength } }, { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide });

export const sky = () => new THREE.ShaderMaterial({
  uniforms: { low: color(0x3a2360), middle: color(0x15123c), high: color(0x050818) }, side: THREE.BackSide, depthWrite: false,
  vertexShader: "varying vec3 way; void main() { way = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform vec3 low; uniform vec3 middle; uniform vec3 high; varying vec3 way; ${NOISE}
    void main() { float h = way.y; vec3 c = h < 0.0 ? middle : mix(low, high, smoothstep(0.0, 0.42, h)); c = mix(middle, c, smoothstep(-0.02, 0.04, h));
      vec2 p = way.xz / (0.3 + abs(h)) * 46.0; float star = step(0.985, chance(floor(p))) * smoothstep(0.35, 0.0, length(fract(p) - 0.5)) * smoothstep(0.05, 0.3, h);
      gl_FragColor = vec4(c + star * 0.8, 1.0); ${END} }`,
});

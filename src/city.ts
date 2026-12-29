import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { Base, Rings, Solid } from './data';
import * as shaders from './shaders';

export const WATER_Y = -7;
type V2 = THREE.Vector2;

const ring = (flat: number[]): V2[] => {
  const out: V2[] = [];
  for (let i = 0; i < flat.length; i += 2) out.push(new THREE.Vector2(flat[i] / 10, flat[i + 1] / 10));
  return out;
};
/** Outer ring counter-clockwise, holes clockwise, so outward normals follow from edge direction. */
const orient = (rings: Rings): V2[][] => rings.map((r, i) => {
  const p = ring(r);
  return THREE.ShapeUtils.isClockWise(p) === (i === 0) ? p.reverse() : p;
});

class Mesher {
  position: number[] = [];
  index: number[] = [];
  extra: Record<string, { size: number; data: number[] }> = {};
  constructor(sizes: Record<string, number> = {}) {
    for (const k in sizes) this.extra[k] = { size: sizes[k], data: [] };
  }
  get count() { return this.position.length / 3; }
  vertex(east: number, up: number, north: number, values: Record<string, number[]> = {}) {
    this.position.push(east, up, -north);
    for (const k in this.extra) this.extra[k].data.push(...values[k]);
  }
  cap(rings: V2[][], up: number, values: Record<string, number[]> = {}) {
    const [outer, ...holes] = rings;
    const start = this.count;
    for (const f of THREE.ShapeUtils.triangulateShape(outer, holes)) this.index.push(...f.map((i) => i + start));
    for (const p of rings.flat()) this.vertex(p.x, up, p.y, values);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    for (const k in this.extra) g.setAttribute(k, new THREE.Float32BufferAttribute(this.extra[k].data, this.extra[k].size));
    g.setIndex(this.index);
    return g;
  }
}

type Shader = { vertexShader: string; fragmentShader: string };
const mesh = (g: THREE.BufferGeometry, s: Shader, order: number, extra: THREE.ShaderMaterialParameters = {}) => {
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ ...s, side: THREE.DoubleSide, ...extra }));
  m.renderOrder = order;
  m.frustumCulled = false;
  return m;
};

function buildings(solids: Solid[], capitol: number) {
  const m = new Mesher({ normal: 3, aCell: 2, aInfo: 4 });
  const line: number[] = [];
  const lineTall: number[] = [];
  const wall = (a: V2, b: V2, lo: number, hi: number, seed: number, flood: number, windows: boolean, top = hi) => {
    const len = a.distanceTo(b);
    if (len < 0.05) return;
    const nx = (b.y - a.y) / len;
    const nz = (b.x - a.x) / len;
    const tall = top > 20;
    const nu = windows ? Math.floor(len / (tall ? 3.4 : 4.2)) : 0;
    const nv = nu ? Math.max(1, Math.round((hi - lo) / 3.4)) : 0;
    const s = m.count;
    const info = [seed, top, 0, flood];
    const normal = [nx, 0, nz];
    // Cells start at 1 so that (0, 0) can mean "no windows".
    const cell = (u: number, v: number) => (nu ? [1 + u * nu, 1 + v * nv] : [0, 0]);
    m.vertex(a.x, lo, a.y, { normal, aCell: cell(0, 0), aInfo: info });
    m.vertex(b.x, lo, b.y, { normal, aCell: cell(1, 0), aInfo: info });
    m.vertex(b.x, hi, b.y, { normal, aCell: cell(1, 1), aInfo: info });
    m.vertex(a.x, hi, a.y, { normal, aCell: cell(0, 1), aInfo: info });
    m.index.push(s, s + 1, s + 2, s, s + 2, s + 3);
  };
  const each = (r: V2[], f: (a: V2, b: V2) => void) => r.forEach((p, i) => f(p, r[(i + 1) % r.length]));

  solids.forEach(([lo10, hi10, dome, owner, raw], i) => {
    const lo = lo10 / 10;
    const hi = hi10 / 10;
    const rings = orient(raw);
    const flood = owner === capitol ? 1 : 0;
    const seed = (owner * 0.61803) % 97 + (i % 13) * 0.01;
    if (dome) {
      const outer = rings[0];
      const c = outer.reduce((s, p) => s.add(p), new THREE.Vector2()).divideScalar(outer.length);
      const level = (k: number) => {
        const a = (k / 10) * (Math.PI / 2);
        return { y: lo + (hi - lo) * Math.sin(a), pts: outer.map((p) => p.clone().sub(c).multiplyScalar(Math.max(Math.cos(a), 0.12)).add(c)) };
      };
      for (let k = 0; k < 10; k++) {
        const a = level(k);
        const b = level(k + 1);
        a.pts.forEach((p, j) => {
          const j2 = (j + 1) % a.pts.length;
          const s = m.count;
          const e = a.pts[j2].clone().sub(p).normalize();
          const v = { normal: [e.y * 0.8, 0.6, e.x * 0.8], aCell: [0, 0], aInfo: [seed, hi + 5, 0, flood] };
          m.vertex(p.x, a.y, p.y, v);
          m.vertex(a.pts[j2].x, a.y, a.pts[j2].y, v);
          m.vertex(b.pts[j2].x, b.y, b.pts[j2].y, v);
          m.vertex(b.pts[j].x, b.y, b.pts[j].y, v);
          m.index.push(s, s + 1, s + 2, s, s + 2, s + 3);
        });
      }
      return;
    }
    const tall = Math.min(1, Math.max(0, (hi - 22) / 25)) * (1 - flood);
    for (const r of rings) {
      each(r, (a, b) => {
        wall(a, b, lo, hi, seed, flood, true);
        line.push(a.x, hi, -a.y, b.x, hi, -b.y);
        lineTall.push(tall, tall);
      });
    }
    m.cap(rings, hi, { normal: [0, 1, 0], aCell: [0, 0], aInfo: [seed, hi, 1, flood] });
  });

  // Cupola: OSM tags the Capitol 64 m tall but maps no solid above the 46 m dome.
  const domeSolid = solids.find((s) => s[2] && s[3] === capitol && s[1] === 460);
  if (domeSolid) {
    const o = ring(domeSolid[4][0]);
    const c = o.reduce((s, p) => s.add(p), new THREE.Vector2()).divideScalar(o.length);
    const circle = (r: number) => Array.from({ length: 12 }, (_, k) =>
      new THREE.Vector2(c.x + r * Math.cos((k * Math.PI) / 6), c.y + r * Math.sin((k * Math.PI) / 6)));
    each(circle(2.4), (a, b) => wall(a, b, 45, 55, 1, 1, false, 90));
    const base = circle(2.7);
    base.forEach((p, k) => {
      const q = base[(k + 1) % 12];
      const s = m.count;
      const v = { normal: [0, 1, 0], aCell: [0, 0], aInfo: [1, 90, 0, 1] };
      m.vertex(p.x, 55, p.y, v);
      m.vertex(q.x, 55, q.y, v);
      m.vertex(c.x, 64, c.y, v);
      m.index.push(s, s + 1, s + 2);
    });
  }

  const eg = new THREE.BufferGeometry();
  eg.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
  eg.setAttribute('aTall', new THREE.Float32BufferAttribute(lineTall, 1));
  const outline = new THREE.LineSegments(eg, new THREE.ShaderMaterial({
    ...shaders.edges, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  }));
  outline.frustumCulled = false;
  return [mesh(m.build(), shaders.building, 4), outline] as const;
}

function land(base: Base) {
  const surface = new Mesher();
  const S = 20000;
  const frame = [[-S, -S], [S, -S], [S, S], [-S, S]].map(([x, y]) => new THREE.Vector2(x, y));
  const water = base.water.map(orient);
  surface.cap([frame, ...water.map((w) => w[0].slice().reverse())], 0);
  const banks = new Mesher();
  for (const w of water) {
    for (const island of w.slice(1)) surface.cap([island.slice().reverse()], 0);
    for (const r of w) {
      r.forEach((p, i) => {
        const q = r[(i + 1) % r.length];
        const s = banks.count;
        banks.vertex(p.x, 0, p.y); banks.vertex(q.x, 0, q.y);
        banks.vertex(q.x, WATER_Y - 1, q.y); banks.vertex(p.x, WATER_Y - 1, p.y);
        banks.index.push(s, s + 1, s + 2, s, s + 2, s + 3);
      });
    }
  }
  const parks = new Mesher();
  for (const p of base.parks) parks.cap(orient(p), 0.12);
  const tint = (r: number, g: number, b: number, grain: number) => ({
    uniforms: { uColor: { value: new THREE.Vector3(r, g, b) }, uGrain: { value: grain } },
  });
  return [
    mesh(surface.build(), shaders.ground, 0, tint(0.013, 0.021, 0.046, 0.7)),
    mesh(banks.build(), shaders.ground, 0, tint(0.012, 0.016, 0.028, 0.5)),
    mesh(parks.build(), shaders.ground, 2, { ...tint(0.010, 0.034, 0.030, 1.3), depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
  ];
}

function roads(base: Base) {
  const m = new Mesher({ aRoad: 3 });
  const lamps: number[] = [];
  const ribbon = (pts: V2[], width: number, rank: number, up: number) => {
    let along = 0;
    pts.forEach((p, i) => {
      const a = pts[Math.max(0, i - 1)];
      const b = pts[Math.min(pts.length - 1, i + 1)];
      const d0 = p.clone().sub(a).normalize();
      const d1 = b.clone().sub(p).normalize();
      const d = d0.clone().add(d1);
      if (d.lengthSq() < 1e-6) d.copy(d1);
      d.normalize();
      const k = (width / 2) / Math.max(0.5, i === 0 || i === pts.length - 1 ? 1 : Math.abs(d.dot(d1)));
      if (i) along += p.distanceTo(pts[i - 1]);
      m.vertex(p.x - d.y * k, up, p.y + d.x * k, { aRoad: [-1, along, rank] });
      m.vertex(p.x + d.y * k, up, p.y - d.x * k, { aRoad: [1, along, rank] });
      if (i) { const s = m.count - 4; m.index.push(s, s + 1, s + 3, s, s + 3, s + 2); }
    });
  };
  // Local streets first, so larger roads paint over them.
  for (const [rank, width, flat] of [...base.roads].sort((a, b) => b[0] - a[0])) {
    const pts = ring(flat);
    ribbon(pts, width, rank, 0.2);
    let carry = 21;
    for (let i = 1; i < pts.length; i++) {
      const d = pts[i].clone().sub(pts[i - 1]);
      const len = d.length();
      for (; carry < len; carry += 42) {
        const side = (Math.round(carry) % 2 ? 1 : -1) * (width / 2 + 0.5);
        const p = pts[i - 1].clone().addScaledVector(d, carry / len);
        if (Math.abs(p.x) < 3300 && Math.abs(p.y) < 2900) lamps.push(p.x - (d.y / len) * side, 8, -(p.y + (d.x / len) * side));
      }
      carry -= len;
    }
  }
  for (const [light, flat] of base.rails) ribbon(ring(flat), light ? 4 : 3, 4, 0.25);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(lamps, 3));
  const uPixels = { value: 1 };
  const points = new THREE.Points(g, new THREE.ShaderMaterial({
    ...shaders.points, uniforms: { uPixels }, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  }));
  points.frustumCulled = false;
  // Max blending: overlapping carriageways and junctions merge without seams.
  const surface = mesh(m.build(), shaders.road, 3, { depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  return { objects: [surface, points], uPixels, lamps };
}

/** Portal towers on the mapped footprints at the mapped height; truss detail is illustrative. */
function towerBridge(bridge: Base['bridge']) {
  const group = new THREE.Group();
  const material = new THREE.ShaderMaterial(shaders.gold);
  const box = new THREE.BoxGeometry(1, 1, 1);
  const centers = bridge.towers.map((t) => {
    const r = ring(t.ring);
    return r.reduce((s, p) => s.add(p), new THREE.Vector2()).divideScalar(r.length);
  });
  const axis = centers[0].clone().sub(centers[1]).normalize();
  const across = new THREE.Vector2(-axis.y, axis.x);
  const angle = Math.atan2(axis.y, axis.x);
  const extent = (pts: V2[], o: V2, d: V2) => {
    const v = pts.map((p) => p.clone().sub(o).dot(d));
    return [Math.min(...v), Math.max(...v)];
  };
  const add = (o: V2, u: number, v: number, y: number, du: number, dv: number, dy: number, tilt = 0, paint = material, order = 4) => {
    const b = new THREE.Mesh(box, paint);
    const p = o.clone().addScaledVector(axis, u).addScaledVector(across, v);
    b.position.set(p.x, y, -p.y);
    b.rotation.set(0, angle, tilt, 'YXZ');
    b.scale.set(du, dy, dv);
    b.renderOrder = order;
    group.add(b);
  };
  bridge.towers.forEach((t, i) => {
    const r = ring(t.ring);
    const o = centers[i];
    const [u0, u1] = extent(r, o, axis);
    const [v0, v1] = extent(r, o, across);
    const du = u1 - u0;
    const leg = (v1 - v0) * 0.2;
    for (const v of [v0 + leg / 2, v1 - leg / 2]) add(o, 0, v, (t.h - 4 + WATER_Y) / 2, du * 0.72, leg, t.h - 4 - WATER_Y);
    add(o, 0, 0, t.h - 5, du * 0.82, v1 - v0, 8);
    add(o, 0, 0, t.h - 0.6, du, v1 - v0 + 1.5, 1.2);
    add(o, 0, 0, t.h * 0.55, du * 0.6, v1 - v0, 3);
    add(o, 0, 0, 9.5, du * 0.6, v1 - v0, 2);
  });
  const deck = bridge.deck.flatMap((d) => ring(d[0]));
  const o = centers[0].clone().add(centers[1]).multiplyScalar(0.5);
  const [d0, d1] = extent(deck, o, axis);
  const half = 8;
  const asphalt = new THREE.ShaderMaterial({ ...shaders.ground, uniforms: { uColor: { value: new THREE.Vector3(0.016, 0.02, 0.036) }, uGrain: { value: 0.3 } } });
  add(o, (d0 + d1) / 2, 0, -0.9, d1 - d0, half * 2, 1.4, 0, asphalt, 2);
  const bay = 9;
  const n = Math.floor((d1 - d0) / bay);
  for (const v of [-half, half]) {
    add(o, (d0 + d1) / 2, v, 7, n * bay, 0.6, 0.7);
    add(o, (d0 + d1) / 2, v, -0.2, d1 - d0, 0.6, 1.6);
    for (let k = 0; k <= n; k++) {
      const u = (d0 + d1) / 2 + (k - n / 2) * bay;
      add(o, u, v, 3.5, 0.5, 0.5, 7);
      if (k < n) add(o, u + bay / 2, v, 3.5, Math.hypot(bay, 7), 0.4, 0.45, (k % 2 ? 1 : -1) * Math.atan2(7, bay));
    }
  }
  return group;
}

export function buildCity(solids: Solid[], base: Base) {
  const group = new THREE.Group();
  const dome = mesh(new THREE.IcosahedronGeometry(100, 4), shaders.sky, -1, { depthWrite: false });
  const lit = roads(base);
  const river = new Reflector(new THREE.PlaneGeometry(40000, 40000), {
    textureWidth: 1080, textureHeight: 1920, clipBias: 0.001, multisample: 4, shader: shaders.water,
  });
  river.rotation.x = -Math.PI / 2;
  river.position.y = WATER_Y;
  river.renderOrder = 1;
  river.frustumCulled = false;
  const [walls, outline] = buildings(solids, base.capitol);
  group.add(dome, ...land(base), river, ...lit.objects, walls, outline, towerBridge(base.bridge));
  const uniforms = (river.material as THREE.ShaderMaterial).uniforms;
  return {
    group,
    walls,
    lamps: lit.lamps,
    update(t: number, pixels: number) {
      uniforms.uTime.value = t;
      lit.uPixels.value = pixels;
    },
  };
}

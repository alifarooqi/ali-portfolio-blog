/**
 * Deterministic low-poly geometry + small vector helpers for the Poly canvas
 * renderer. Everything is precomputed once at module load so each animation
 * frame only rotates and projects a fixed vertex list.
 */

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Vec2 {
  x: number;
  y: number;
}

export type Rgb = [number, number, number];

export const fract = (value: number) => value - Math.floor(value);
export const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));
export const lerp = (from: number, to: number, t: number) => from + (to - from) * t;

export function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  const k = clamp(t, 0, 1);
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)];
}

export function rgba(color: Rgb, alpha: number): string {
  return `rgba(${Math.round(color[0])}, ${Math.round(color[1])}, ${Math.round(color[2])}, ${clamp(
    alpha,
    0,
    1
  )})`;
}

export const v3 = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
export const add3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub3 = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const scale3 = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const dot3 = (a: Vec3, b: Vec3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross3 = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
export function normalize3(a: Vec3): Vec3 {
  const length = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / length, y: a.y / length, z: a.z / length };
}

export interface Euler {
  x: number;
  y: number;
  z: number;
}

/** Rotate a vector by X, then Y, then Z (radians). */
export function rotate3(p: Vec3, r: Euler): Vec3 {
  const cx = Math.cos(r.x);
  const sx = Math.sin(r.x);
  const cy = Math.cos(r.y);
  const sy = Math.sin(r.y);
  const cz = Math.cos(r.z);
  const sz = Math.sin(r.z);

  const y1 = p.y * cx - p.z * sx;
  const z1 = p.y * sx + p.z * cx;
  const x1 = p.x;

  const x2 = x1 * cy + z1 * sy;
  const z2 = -x1 * sy + z1 * cy;
  const y2 = y1;

  return {
    x: x2 * cz - y2 * sz,
    y: x2 * sz + y2 * cz,
    z: z2,
  };
}

/** Monotone-chain convex hull of projected vertices. */
export function convexHull(points: Vec2[]): Vec2[] {
  const sorted = [...points].sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  if (sorted.length <= 2) return sorted;
  const cross = (o: Vec2, a: Vec2, b: Vec2) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Vec2[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }
  const upper: Vec2[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

const GOLDEN = (1 + Math.sqrt(5)) / 2;
const RAW_ICOSA: Vec3[] = [
  [-1, GOLDEN, 0],
  [1, GOLDEN, 0],
  [-1, -GOLDEN, 0],
  [1, -GOLDEN, 0],
  [0, -1, GOLDEN],
  [0, 1, GOLDEN],
  [0, -1, -GOLDEN],
  [0, 1, -GOLDEN],
  [GOLDEN, 0, -1],
  [GOLDEN, 0, 1],
  [-GOLDEN, 0, -1],
  [-GOLDEN, 0, 1],
].map(([x, y, z]) => normalize3(v3(x, y, z)));

const ICOSA_FACES: [number, number, number][] = [
  [0, 11, 5],
  [0, 5, 1],
  [0, 1, 7],
  [0, 7, 10],
  [0, 10, 11],
  [1, 5, 9],
  [5, 11, 4],
  [11, 10, 2],
  [10, 7, 6],
  [7, 1, 8],
  [3, 9, 4],
  [3, 4, 2],
  [3, 2, 6],
  [3, 6, 8],
  [3, 8, 9],
  [4, 9, 5],
  [2, 4, 11],
  [6, 2, 10],
  [8, 6, 7],
  [9, 8, 1],
];

/** Gentle, deterministic radial displacement so facets feel hand-cut rather than CAD-perfect. */
function carve(vertex: Vec3, index: number): Vec3 {
  const bump =
    0.5 * Math.sin(vertex.x * 4.7 + vertex.y * 2.9 + 0.8) +
    0.3 * Math.sin(vertex.y * 5.3 + vertex.z * 3.7 + 1.6) +
    0.2 * Math.sin(vertex.z * 6.1 + vertex.x * 2.1 + 2.4);
  const radius = 1 + bump * 0.036 + 0.012 * Math.sin(index * 2.3 + 0.4);
  return scale3(vertex, radius);
}

/** Subdivide each icosahedron face once → 42 vertices / 80 facets. */
function createFacetedCore(): {
  verts: Vec3[];
  faces: [number, number, number][];
  normals: Vec3[];
} {
  const verts: Vec3[] = [];
  const faces: [number, number, number][] = [];
  const cache = new Map<string, number>();

  const pushVertex = (p: Vec3) => {
    const id = verts.length;
    verts.push(p);
    return id;
  };

  for (const raw of RAW_ICOSA) pushVertex(raw);

  const midpoint = (a: number, b: number) => {
    const key = a < b ? `${a}-${b}` : `${b}-${a}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;
    const mid = normalize3(add3(verts[a], verts[b]));
    const id = pushVertex(mid);
    cache.set(key, id);
    return id;
  };

  const subdivided: [number, number, number][] = [];
  for (const [a, b, c] of ICOSA_FACES) {
    const ab = midpoint(a, b);
    const bc = midpoint(b, c);
    const ca = midpoint(c, a);
    subdivided.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
  }

  // Carve after subdivision so shared vertices stay welded.
  const carved = verts.map((vertex, index) => carve(vertex, index));

  // Normalise winding so every face normal points outward.
  const normals: Vec3[] = [];
  for (const [a, b, c] of subdivided) {
    const normal = normalize3(cross3(sub3(carved[b], carved[a]), sub3(carved[c], carved[a])));
    const centroid = normalize3(add3(add3(carved[a], carved[b]), carved[c]));
    if (dot3(normal, centroid) < 0) {
      faces.push([a, c, b]);
      normals.push(scale3(normal, -1));
    } else {
      faces.push([a, b, c]);
      normals.push(normal);
    }
  }

  return { verts: carved, faces, normals };
}

export const POLY_CORE = createFacetedCore();

export interface PolyCage {
  nodes: Vec3[];
  edges: [number, number][];
  phases: number[];
}

/** Clean 12-vertex / 30-edge icosahedral node cage at r = 1.34R before scaling. */
function createCage(): PolyCage {
  const edgeKeys = new Set<string>();
  const edges: [number, number][] = [];
  for (const [a, b, c] of ICOSA_FACES) {
    for (const [lo, hi] of [
      [a, b],
      [b, c],
      [c, a],
    ]) {
      const key = lo < hi ? `${lo}-${hi}` : `${hi}-${lo}`;
      if (!edgeKeys.has(key)) {
        edgeKeys.add(key);
        edges.push(lo < hi ? [lo, hi] : [hi, lo]);
      }
    }
  }
  const nodes = RAW_ICOSA.map((node, index) => {
    const radial = 1.34 * (1 + 0.018 * Math.sin(index * 2.37 + 0.8));
    return v3(node.x * radial * 1.025, node.y * radial * 0.985, node.z * radial * 0.945);
  });
  const phases = RAW_ICOSA.map((_, index) => fract(Math.sin(index * 12.9898 + 4.1414) * 43758.5453));
  return { nodes, edges, phases };
}

export const POLY_CAGE = createCage();

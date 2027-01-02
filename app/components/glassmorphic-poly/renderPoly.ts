/**
 * Canvas 2D renderer for Glassmorphic Poly (Concept 1).
 *
 * Everything is drawn in a fixed 512 × 512 virtual square and scaled to the
 * requested CSS size, so a 40px avatar and a 400px hero share the same layout.
 * A `px` factor (virtual units per CSS pixel) derives minimum stroke widths
 * and glint radii so the face, orbit tips and cage vertices never fall below
 * roughly one physical pixel on small badges.
 */

import {
  POLY_CAGE,
  POLY_CORE,
  type Euler,
  type Rgb,
  type Vec2,
  type Vec3,
  clamp,
  convexHull,
  dot3,
  fract,
  lerp,
  mixRgb,
  normalize3,
  rgba,
  rotate3,
  smoothstep,
} from "./polyGeometry";
import type { PolyState } from "./polyMachine";

export interface PolyPose {
  /** Seconds since mount / static reset (animation clock). */
  clock: number;
  /** Accumulated orbit phase; keeps moving continuously when state speeds change. */
  orbitAngle: number;
  /** Current smoothed orbit-rate multiplier. */
  orbitSpeed: number;
  /** 0..1 idle sway amplitude. */
  float: number;
  /** Emissive intensity (~0.7..1.25). */
  glow: number;
  /** -1..1 pointer look, used for pupil offset + slight body turn. */
  lookX: number;
  lookY: number;
  /** Smoothed pointer position for parallax. */
  pointerX: number;
  pointerY: number;
  blink: number;
  happy: number;
  browLeft: number;
  browRight: number;
  browTilt: number;
  mouthOpen: number;
  mouthO: number;
  eyeWide: number;
  pulse: number;
  minimized: number;
  /** Seconds since the success celebration began, or -1 when inactive. */
  celebrateAge: number;
}

export interface DrawPolyOptions {
  ctx: CanvasRenderingContext2D;
  /** CSS pixel size of the square canvas. */
  cssSize: number;
  dpr: number;
  theme: "dark" | "light";
  backdrop: boolean;
  state: PolyState;
  pose: PolyPose;
}

const SIZE = 512;
const CX = SIZE / 2;
const CY = SIZE / 2;
const R_BASE = 122;
const TAU = Math.PI * 2;

const KEY_LIGHT = normalize3({ x: -0.46, y: 0.68, z: 0.57 });
const FILL_LIGHT = normalize3({ x: 0.64, y: -0.3, z: 0.52 });
const HALF_LIGHT = normalize3({
  x: KEY_LIGHT.x,
  y: KEY_LIGHT.y,
  z: KEY_LIGHT.z + 1,
});

interface PolyPalette {
  halo: Rgb;
  haloStrength: number;
  tileTop: string;
  tileBottom: string;
  tileGlow: Rgb;
  tileGlowStrength: number;
  tileRim: string;
  grid: string;
  glassDeep: Rgb;
  glassMid: Rgb;
  glassLight: Rgb;
  glassRim: Rgb;
  glassSpec: Rgb;
  orbitHead: Rgb;
  orbitMid: Rgb;
  orbitTail: Rgb;
  orbitGlow: Rgb;
  bead: Rgb;
  cageEdge: Rgb;
  cageGlow: Rgb;
  nodeCore: Rgb;
  eyeInk: Rgb;
  scleraTop: Rgb;
  scleraMid: Rgb;
  scleraBottom: Rgb;
  irisCore: Rgb;
  irisMid: Rgb;
  irisDeep: Rgb;
  pupil: Rgb;
  brow: Rgb;
  browHighlight: Rgb;
  mouthInside: Rgb;
  mouthGlow: Rgb;
  spark: Rgb;
  outline: string;
}

const PALETTES: Record<"dark" | "light", PolyPalette> = {
  dark: {
    halo: [54, 150, 255],
    haloStrength: 0.58,
    tileTop: "#12263f",
    tileBottom: "#060d1a",
    tileGlow: [42, 140, 255],
    tileGlowStrength: 0.3,
    tileRim: "rgba(141, 205, 255, 0.2)",
    grid: "rgba(141, 205, 255, 0.05)",
    glassDeep: [6, 30, 102],
    glassMid: [21, 92, 222],
    glassLight: [92, 201, 255],
    glassRim: [104, 220, 255],
    glassSpec: [232, 250, 255],
    orbitHead: [43, 184, 255],
    orbitMid: [125, 230, 255],
    orbitTail: [70, 200, 255],
    orbitGlow: [52, 167, 255],
    bead: [221, 249, 255],
    cageEdge: [126, 205, 255],
    cageGlow: [50, 164, 255],
    nodeCore: [233, 251, 255],
    eyeInk: [4, 20, 52],
    scleraTop: [172, 204, 238],
    scleraMid: [250, 253, 255],
    scleraBottom: [208, 233, 252],
    irisCore: [132, 236, 255],
    irisMid: [37, 134, 255],
    irisDeep: [8, 42, 126],
    pupil: [3, 12, 28],
    brow: [5, 23, 54],
    browHighlight: [116, 174, 234],
    mouthInside: [5, 23, 54],
    mouthGlow: [101, 216, 255],
    spark: [186, 239, 255],
    outline: "rgba(3, 15, 40, 0.92)",
  },
  light: {
    halo: [48, 126, 246],
    haloStrength: 0.3,
    tileTop: "#f7faff",
    tileBottom: "#e6effc",
    tileGlow: [92, 170, 255],
    tileGlowStrength: 0.22,
    tileRim: "rgba(37, 99, 235, 0.2)",
    grid: "rgba(37, 99, 235, 0.055)",
    glassDeep: [9, 34, 112],
    glassMid: [25, 96, 228],
    glassLight: [86, 196, 255],
    glassRim: [36, 145, 245],
    glassSpec: [228, 247, 255],
    orbitHead: [26, 111, 216],
    orbitMid: [32, 134, 232],
    orbitTail: [30, 124, 220],
    orbitGlow: [43, 138, 255],
    // Deeper beads and vertices keep contrast on paper-coloured tiles, where
    // white-hot dots would wash out.
    bead: [14, 74, 164],
    cageEdge: [44, 124, 224],
    cageGlow: [48, 136, 250],
    nodeCore: [20, 82, 170],
    eyeInk: [4, 20, 52],
    scleraTop: [182, 208, 238],
    scleraMid: [252, 254, 255],
    scleraBottom: [214, 235, 252],
    irisCore: [132, 236, 255],
    irisMid: [37, 134, 255],
    irisDeep: [8, 42, 126],
    pupil: [3, 12, 28],
    brow: [5, 23, 54],
    browHighlight: [130, 178, 228],
    mouthInside: [5, 23, 54],
    mouthGlow: [101, 216, 255],
    spark: [116, 188, 247],
    outline: "rgba(3, 15, 40, 0.92)",
  },
};

/* -------------------------------------------------------------------------- */
/*  Path / paint helpers                                                       */
/* -------------------------------------------------------------------------- */

function roundedRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function tracePolygon(ctx: CanvasRenderingContext2D, pts: Vec2[], close = true) {
  if (pts.length === 0) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (close) ctx.closePath();
}

function strokeTaperedPolyline(
  ctx: CanvasRenderingContext2D,
  points: Vec2[],
  widthAt: (t: number) => number,
  color: string,
  minWidth = 0.01
) {
  if (points.length < 2) return;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = color;
  const count = points.length - 1;
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const width = Math.max(minWidth, widthAt(t));
    if (width <= 0.01) continue;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(points[i].x, points[i].y);
    ctx.lineTo(points[i + 1].x, points[i + 1].y);
    ctx.stroke();
  }
}

/* -------------------------------------------------------------------------- */
/*  Backdrop + halo                                                            */
/* -------------------------------------------------------------------------- */

function drawBackdrop(ctx: CanvasRenderingContext2D, palette: PolyPalette) {
  ctx.save();
  roundedRectPath(ctx, 8, 8, SIZE - 16, SIZE - 16, 108);
  ctx.clip();

  const tile = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  tile.addColorStop(0, palette.tileTop);
  tile.addColorStop(0.55, palette.tileTop);
  tile.addColorStop(1, palette.tileBottom);
  ctx.fillStyle = tile;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Soft radial stage light behind the core.
  const bloom = ctx.createRadialGradient(CX, CY + 14, 12, CX, CY + 14, 238);
  bloom.addColorStop(0, rgba(palette.tileGlow, palette.tileGlowStrength));
  bloom.addColorStop(0.55, rgba(palette.tileGlow, palette.tileGlowStrength * 0.34));
  bloom.addColorStop(1, rgba(palette.tileGlow, 0));
  ctx.fillStyle = bloom;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Faint technical grid.
  ctx.strokeStyle = palette.grid;
  ctx.lineWidth = 1.4;
  const step = 32;
  const offset = 16;
  for (let x = offset; x < SIZE; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, SIZE);
    ctx.stroke();
  }
  for (let y = offset; y < SIZE; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(SIZE, y);
    ctx.stroke();
  }

  // Subtle edge shading keeps the centre luminous. Dark theme uses a navy
  // vignette; light theme lifts the centre with a soft white bloom instead so
  // the tile never turns muddy grey.
  if (palette === PALETTES.dark) {
    const vignette = ctx.createRadialGradient(CX, CY, 140, CX, CY, 330);
    vignette.addColorStop(0, "rgba(0, 0, 0, 0)");
    vignette.addColorStop(1, "rgba(2, 8, 22, 0.34)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, SIZE, SIZE);
  } else {
    const lift = ctx.createRadialGradient(CX, CY, 40, CX, CY, 300);
    lift.addColorStop(0, "rgba(255, 255, 255, 0.55)");
    lift.addColorStop(0.6, "rgba(255, 255, 255, 0.16)");
    lift.addColorStop(1, "rgba(255, 255, 255, 0)");
    ctx.fillStyle = lift;
    ctx.fillRect(0, 0, SIZE, SIZE);
  }
  ctx.restore();

  roundedRectPath(ctx, 8, 8, SIZE - 16, SIZE - 16, 108);
  ctx.strokeStyle = palette.tileRim;
  ctx.lineWidth = 2.4;
  ctx.stroke();
}

function drawHalo(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  palette: PolyPalette,
  energy: number
) {
  const strength = palette.haloStrength * clamp(energy, 0.4, 1.3);
  ctx.save();
  ctx.globalCompositeOperation = palette === PALETTES.light ? "source-over" : "lighter";
  const glow = ctx.createRadialGradient(cx, cy, radius * 0.32, cx, cy, radius * 2.1);
  glow.addColorStop(0, rgba(palette.halo, strength));
  glow.addColorStop(0.42, rgba(palette.halo, strength * 0.42));
  glow.addColorStop(0.72, rgba(palette.halo, strength * 0.12));
  glow.addColorStop(1, rgba(palette.halo, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 2.12, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/*  Glass core                                                                 */
/* -------------------------------------------------------------------------- */

interface CoreFrame {
  points: Vec2[];
  z: number[];
  hull: Vec2[];
}

function projectCore(coreRot: Euler, radius: number): CoreFrame {
  const points: Vec2[] = [];
  const z: number[] = [];
  for (const vertex of POLY_CORE.verts) {
    const p = rotate3(vertex, coreRot);
    points.push({ x: CX + p.x * radius, y: CY - p.y * radius });
    z.push(p.z);
  }
  return { points, z, hull: convexHull(points) };
}

function drawCore(
  ctx: CanvasRenderingContext2D,
  radius: number,
  frame: CoreFrame,
  coreRot: Euler,
  palette: PolyPalette,
  pose: PolyPose,
  px: number,
  compact: boolean
) {
  const { points, hull } = frame;
  const rotNormals = POLY_CORE.normals.map((normal) => rotate3(normal, coreRot));

  // --- Deep glass + self-illumination, filled straight onto the silhouette
  // path (no clip) so Canvas anti-aliases the edge instead of hard-clipping it.
  const body = ctx.createLinearGradient(CX - radius * 0.72, CY - radius * 0.82, CX + radius * 0.62, CY + radius * 0.8);
  body.addColorStop(0, rgba(palette.glassMid, 1));
  body.addColorStop(0.45, rgba(palette.glassDeep, 1));
  body.addColorStop(1, rgba(mixRgb(palette.glassDeep, [2, 10, 42], 0.35), 1));
  tracePolygon(ctx, hull);
  ctx.fillStyle = body;
  ctx.fill();

  // Self-illuminated core: brightest slightly above centre, like a light
  // trapped inside the glass.
  const inner = ctx.createRadialGradient(
    CX - radius * 0.03,
    CY - radius * 0.08,
    radius * 0.02,
    CX,
    CY,
    radius * 0.9
  );
  inner.addColorStop(0, rgba([142, 231, 255], 0.92 * clamp(pose.glow, 0.5, 1.2)));
  inner.addColorStop(0.24, rgba([69, 186, 255], 0.72 * clamp(pose.glow, 0.5, 1.2)));
  inner.addColorStop(0.55, rgba([25, 105, 236], 0.42));
  inner.addColorStop(1, rgba([5, 22, 82], 0.08));
  tracePolygon(ctx, hull);
  ctx.fillStyle = inner;
  ctx.fill();

  // Back-facing facets read as inner refraction through the glass volume. For
  // this near-convex solid they sit inside the silhouette, so they need no
  // clip path either.
  for (let i = 0; i < POLY_CORE.faces.length; i++) {
    const n = rotNormals[i];
    if (n.z >= -0.02) continue;
    const [a, b, c] = POLY_CORE.faces[i];
    const glint = clamp(dot3(n, FILL_LIGHT), 0, 1);
    ctx.beginPath();
    ctx.moveTo(points[a].x, points[a].y);
    ctx.lineTo(points[b].x, points[b].y);
    ctx.lineTo(points[c].x, points[c].y);
    ctx.closePath();
    ctx.fillStyle = rgba(mixRgb([8, 36, 124], [78, 176, 255], glint * 0.75), 0.17 + glint * 0.11);
    ctx.fill();
    if (!compact) {
      ctx.strokeStyle = rgba([150, 222, 255], 0.06);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    }
  }

  // --- Front facets, painted far → near.
  const order: { index: number; depth: number }[] = [];
  for (let i = 0; i < POLY_CORE.faces.length; i++) {
    const n = rotNormals[i];
    if (n.z <= 0.015) continue;
    const [a, b, c] = POLY_CORE.faces[i];
    order.push({ index: i, depth: (frame.z[a] + frame.z[b] + frame.z[c]) / 3 });
  }
  order.sort((left, right) => left.depth - right.depth);

  ctx.save();
  ctx.lineJoin = "round";

  for (const { index } of order) {
    const [a, b, c] = POLY_CORE.faces[index];
    const n = rotNormals[index];
    const diffuse = Math.max(0, dot3(n, KEY_LIGHT));
    const bounce = Math.max(0, dot3(n, FILL_LIGHT));
    const fresnel = Math.pow(1 - clamp(n.z, 0, 1), 2.2);
    const specular = Math.pow(Math.max(0, dot3(n, HALF_LIGHT)), 22);
    const variation = (fract(Math.sin(index * 12.9898 + 3.17) * 43758.5453) - 0.5) * 0.07;
    const lift = smoothstep(-0.55, 0.78, (frame.points[a].y + frame.points[b].y + frame.points[c].y) / 3 / radius * -1);
    const t = clamp(0.11 + diffuse * 0.72 + bounce * 0.08 + variation + lift * 0.1, 0, 1);

    let color: Rgb =
      t < 0.54
        ? mixRgb(palette.glassDeep, palette.glassMid, t / 0.54)
        : mixRgb(palette.glassMid, palette.glassLight, (t - 0.54) / 0.46);
    color = mixRgb(color, palette.glassRim, fresnel * 0.36);
    if (specular > 0.01) color = mixRgb(color, palette.glassSpec, specular * 0.5);

    ctx.beginPath();
    ctx.moveTo(points[a].x, points[a].y);
    ctx.lineTo(points[b].x, points[b].y);
    ctx.lineTo(points[c].x, points[c].y);
    ctx.closePath();
    ctx.fillStyle = rgba(color, 0.89);
    ctx.fill();

    if (!compact) {
      ctx.strokeStyle = rgba([176, 231, 255], 0.08 + diffuse * 0.11 + specular * 0.22);
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
  }

  ctx.restore();

  // Overlays are clipped to the faceted silhouette.
  ctx.save();
  tracePolygon(ctx, hull);
  ctx.clip();

  // Self-illumination bloom spilling over the centre facets.
  ctx.globalCompositeOperation = "lighter";
  const bloom = ctx.createRadialGradient(
    CX - radius * 0.04,
    CY - radius * 0.08,
    0,
    CX - radius * 0.04,
    CY - radius * 0.08,
    radius * 0.78
  );
  bloom.addColorStop(0, rgba([150, 233, 255], 0.28 * clamp(pose.glow, 0.6, 1.2)));
  bloom.addColorStop(0.45, rgba([58, 172, 255], 0.1));
  bloom.addColorStop(1, rgba([40, 140, 255], 0));
  ctx.fillStyle = bloom;
  ctx.fillRect(CX - radius * 1.2, CY - radius * 1.2, radius * 2.4, radius * 2.4);

  // Broad softbox reflection (top-left).
  const softbox = ctx.createRadialGradient(
    CX - radius * 0.36,
    CY - radius * 0.4,
    0,
    CX - radius * 0.36,
    CY - radius * 0.4,
    radius * 0.7
  );
  softbox.addColorStop(0, rgba(palette.glassSpec, 0.44));
  softbox.addColorStop(0.38, rgba(palette.glassSpec, 0.16));
  softbox.addColorStop(1, rgba(palette.glassSpec, 0));
  ctx.fillStyle = softbox;
  ctx.fillRect(CX - radius * 1.2, CY - radius * 1.2, radius * 2.4, radius * 2.4);

  // Crisp primary specular — rotated ellipse near the upper-left shoulder.
  ctx.save();
  ctx.translate(CX - radius * 0.39, CY - radius * 0.4);
  ctx.rotate(-0.62);
  const spec = ctx.createRadialGradient(0, 0, 0, 0, 0, radius * 0.27);
  spec.addColorStop(0, rgba([255, 255, 255], 0.95));
  spec.addColorStop(0.42, rgba(palette.glassSpec, 0.6));
  spec.addColorStop(1, rgba(palette.glassSpec, 0));
  ctx.scale(1, 0.38);
  ctx.fillStyle = spec;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.27, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Small secondary glint.
  const glint = ctx.createRadialGradient(
    CX - radius * 0.1,
    CY - radius * 0.58,
    0,
    CX - radius * 0.1,
    CY - radius * 0.58,
    radius * 0.085
  );
  glint.addColorStop(0, rgba([255, 255, 255], 0.85));
  glint.addColorStop(1, rgba(palette.glassSpec, 0));
  ctx.fillStyle = glint;
  ctx.beginPath();
  ctx.arc(CX - radius * 0.1, CY - radius * 0.58, radius * 0.085, 0, TAU);
  ctx.fill();

  // Cyan caustic hugging the lower rim.
  ctx.save();
  const caustic = ctx.createLinearGradient(CX - radius, CY, CX + radius, CY);
  caustic.addColorStop(0, rgba([93, 219, 255], 0));
  caustic.addColorStop(0.34, rgba([93, 219, 255], 0.32));
  caustic.addColorStop(0.58, rgba([189, 244, 255], 0.85));
  caustic.addColorStop(0.82, rgba([93, 219, 255], 0.34));
  caustic.addColorStop(1, rgba([93, 219, 255], 0));
  ctx.strokeStyle = caustic;
  ctx.lineCap = "round";
  ctx.lineWidth = radius * 0.085;
  ctx.beginPath();
  ctx.arc(CX, CY, radius * 0.905, Math.PI * 0.16, Math.PI * 0.84);
  ctx.stroke();
  ctx.globalAlpha = 0.32;
  ctx.lineWidth = radius * 0.03;
  ctx.beginPath();
  ctx.arc(CX, CY, radius * 0.88, Math.PI * 0.24, Math.PI * 0.76);
  ctx.strokeStyle = rgba([235, 251, 255], 0.95);
  ctx.stroke();
  ctx.restore();

  ctx.restore(); // end hull clip

  // Faceted silhouette rim: bright where the sky hits, cyan where it refracts.
  const rim = ctx.createLinearGradient(CX - radius * 0.7, CY - radius * 0.8, CX + radius * 0.72, CY + radius * 0.78);
  rim.addColorStop(0, rgba([236, 251, 255], 0.86));
  rim.addColorStop(0.34, rgba([136, 207, 255], 0.34));
  rim.addColorStop(0.68, rgba(palette.glassRim, 0.55));
  rim.addColorStop(1, rgba([151, 238, 255], 0.9));
  ctx.lineJoin = "round";
  ctx.strokeStyle = rim;
  ctx.lineWidth = Math.max(2.6, 0.85 * px);
  tracePolygon(ctx, hull);
  ctx.stroke();
}

/* -------------------------------------------------------------------------- */
/*  Face painted onto the front hemisphere                                     */
/* -------------------------------------------------------------------------- */

interface FaceProjector {
  radius: number;
  body: Euler;
}

interface EyeSpec {
  lon: number;
  lat: number;
  ax: number;
  ay: number;
  irisAx: number;
  irisAy: number;
  pupilAx: number;
  pupilAy: number;
  lookShiftX: number;
  lookShiftY: number;
}

const EYE: Omit<EyeSpec, "lon"> = {
  lat: 0.048,
  ax: 0.3,
  ay: 0.36,
  irisAx: 0.156,
  irisAy: 0.184,
  pupilAx: 0.083,
  pupilAy: 0.098,
  lookShiftX: 0.34,
  lookShiftY: 0.29,
};

function spherePoint(lon: number, lat: number, fp: FaceProjector) {
  const cosLat = Math.cos(lat);
  const local: Vec3 = { x: cosLat * Math.sin(lon), y: Math.sin(lat), z: cosLat * Math.cos(lon) };
  const rotated = rotate3(local, fp.body);
  return {
    x: CX + rotated.x * fp.radius,
    y: CY - rotated.y * fp.radius,
    z: rotated.z,
  };
}

interface DiscOptions {
  lon: number;
  lat: number;
  ax: number;
  ay: number;
  scale?: number;
  frown?: number;
  samples?: number;
}

/**
 * Trace a spherical-cap disc projected through the body rotation. Because the
 * boundary lives on the sphere (longitude / latitude), an eye near the edge
 * foreshortens naturally and its outline always follows the glass normal.
 */
function traceSphericalDisc(
  ctx: CanvasRenderingContext2D,
  fp: FaceProjector,
  { lon, lat, ax, ay, scale = 1, frown = 0, samples = 44 }: DiscOptions
) {
  const lonScale = 1 / Math.max(0.45, Math.cos(lat));
  for (let i = 0; i <= samples; i++) {
    const theta = (i / samples) * TAU;
    const px = Math.cos(theta) * ax * scale;
    const py = Math.sin(theta) * ay * scale * (1 - 0.92 * clamp(frown, 0, 1));
    const point = spherePoint(lon + px * lonScale, lat + py, fp);
    if (i === 0) ctx.moveTo(point.x, point.y);
    else ctx.lineTo(point.x, point.y);
  }
  ctx.closePath();
}

function sphericalArc(
  fp: FaceProjector,
  lonCenter: number,
  latCenter: number,
  halfLon: number,
  latAt: (u: number) => number,
  samples: number
): Vec2[] {
  const lonScale = 1 / Math.max(0.45, Math.cos(latCenter));
  const points: Vec2[] = [];
  for (let i = 0; i <= samples; i++) {
    const u = lerp(-1, 1, i / samples);
    const p = spherePoint(lonCenter + u * halfLon * lonScale, latCenter + latAt(u), fp);
    points.push({ x: p.x, y: p.y });
  }
  return points;
}

function drawEyes(
  ctx: CanvasRenderingContext2D,
  fp: FaceProjector,
  palette: PolyPalette,
  pose: PolyPose,
  radius: number,
  px: number,
  compact: boolean
) {
  const outlineWidth = Math.max(0.036 * radius, 0.72 * px);

  for (const side of [-1, 1] as const) {
    const lon = side * 0.405;
    const lat = EYE.lat;
    const center = spherePoint(lon, lat, fp);
    const eyeWide = pose.eyeWide;
    const blink = clamp(pose.blink, 0, 1);
    const happy = clamp(pose.happy, 0, 1);

    // Socket occlusion seated on the glass — a soft, unclipped well that fades
    // to nothing before its own edge, so it reads as depth rather than a ring.
    ctx.save();
    ctx.translate(center.x + side * radius * 0.008, center.y - radius * 0.012);
    ctx.scale(1, 1.16);
    const socketRadius = radius * 0.66;
    const socket = ctx.createRadialGradient(0, 0, radius * 0.08, 0, 0, socketRadius);
    socket.addColorStop(0, rgba([2, 11, 40], 0.46));
    socket.addColorStop(0.42, rgba([2, 12, 44], 0.3));
    socket.addColorStop(0.72, rgba([2, 14, 48], 0.1));
    socket.addColorStop(1, rgba([2, 14, 48], 0));
    ctx.fillStyle = socket;
    ctx.beginPath();
    ctx.arc(0, 0, socketRadius, 0, TAU);
    ctx.fill();
    ctx.restore();

    // --- Open eye (fades into happy arcs during success).
    const openAlpha = 1 - happy;
    if (openAlpha > 0.012) {
      ctx.save();
      ctx.globalAlpha = openAlpha;

      ctx.beginPath();
      traceSphericalDisc(ctx, fp, {
        lon,
        lat,
        ax: EYE.ax * eyeWide,
        ay: EYE.ay * eyeWide,
        frown: blink,
      });
      const top = spherePoint(lon, lat + EYE.ay * eyeWide * (1 - 0.9 * blink), fp);
      const bottom = spherePoint(lon, lat - EYE.ay * eyeWide * (1 - 0.9 * blink), fp);
      const sclera = ctx.createLinearGradient(0, top.y, 0, bottom.y);
      sclera.addColorStop(0, rgba(palette.scleraTop, 1));
      sclera.addColorStop(0.34, rgba(palette.scleraMid, 1));
      sclera.addColorStop(0.76, rgba(palette.scleraMid, 1));
      sclera.addColorStop(1, rgba(palette.scleraBottom, 1));
      ctx.fillStyle = sclera;
      ctx.fill();

      // Everything inside the eye is clipped to the curved sclera cap.
      ctx.save();
      ctx.beginPath();
      traceSphericalDisc(ctx, fp, {
        lon,
        lat,
        ax: EYE.ax * eyeWide,
        ay: EYE.ay * eyeWide,
        frown: blink,
      });
      ctx.clip();

      // Iris + pupil follow the pointer, sliding across the spherical cap.
      const lookScale = (1 - blink * 0.55) * eyeWide;
      const irisLon = lon + (pose.lookX * EYE.lookShiftX * EYE.ax) / Math.cos(lat);
      const irisLat = lat + pose.lookY * EYE.lookShiftY * EYE.ay;
      const irisAx = EYE.irisAx * lookScale;
      const irisAy = EYE.irisAy * lookScale * (1 - 0.55 * blink);
      const irisCenter = spherePoint(irisLon, irisLat, fp);
      const irisW = irisAx * fp.radius;
      const irisH = irisAy * fp.radius;

      ctx.beginPath();
      traceSphericalDisc(ctx, fp, { lon: irisLon, lat: irisLat, ax: irisAx, ay: irisAy, samples: 36 });
      const iris = ctx.createRadialGradient(
        irisCenter.x - irisW * 0.22,
        irisCenter.y - irisH * 0.24,
        irisW * 0.06,
        irisCenter.x,
        irisCenter.y,
        irisW * 1.12
      );
      iris.addColorStop(0, rgba(palette.irisCore, 1));
      iris.addColorStop(0.34, rgba(palette.irisMid, 1));
      iris.addColorStop(0.82, rgba(palette.irisDeep, 1));
      iris.addColorStop(1, rgba(mixRgb(palette.irisDeep, [2, 10, 34], 0.55), 1));
      ctx.fillStyle = iris;
      ctx.fill();

      // Luminous lower crescent = light refracting through the eye lens.
      ctx.save();
      ctx.beginPath();
      traceSphericalDisc(ctx, fp, { lon: irisLon, lat: irisLat, ax: irisAx, ay: irisAy, samples: 36 });
      ctx.clip();
      const crescent = ctx.createRadialGradient(
        irisCenter.x + irisW * 0.18,
        irisCenter.y + irisH * 0.72,
        irisW * 0.05,
        irisCenter.x + irisW * 0.12,
        irisCenter.y + irisH * 0.55,
        irisW * 0.86
      );
      crescent.addColorStop(0, rgba([156, 241, 255], 0.72));
      crescent.addColorStop(0.55, rgba([72, 189, 255], 0.26));
      crescent.addColorStop(1, rgba([72, 189, 255], 0));
      ctx.fillStyle = crescent;
      ctx.fillRect(irisCenter.x - irisW * 1.4, irisCenter.y - irisH * 1.4, irisW * 2.8, irisH * 2.8);
      ctx.restore();

      // Limbal ring.
      ctx.strokeStyle = rgba([4, 20, 58], 0.82);
      ctx.lineWidth = Math.max(0.014 * radius, 0.34 * px);
      ctx.beginPath();
      traceSphericalDisc(ctx, fp, { lon: irisLon, lat: irisLat, ax: irisAx, ay: irisAy, samples: 36 });
      ctx.stroke();

      // Pupil.
      const pupilLon = irisLon + (pose.lookX * 0.024) / Math.cos(lat);
      const pupilLat = irisLat + pose.lookY * 0.019;
      const pupilAx = EYE.pupilAx * lookScale;
      const pupilAy = EYE.pupilAy * lookScale * (1 - 0.55 * blink);
      const pupilCenter = spherePoint(pupilLon, pupilLat, fp);
      const pupilW = pupilAx * fp.radius;
      const pupilH = pupilAy * fp.radius;
      const pupil = ctx.createRadialGradient(
        pupilCenter.x - pupilW * 0.15,
        pupilCenter.y - pupilH * 0.18,
        pupilW * 0.1,
        pupilCenter.x,
        pupilCenter.y,
        Math.max(pupilW, pupilH) * 1.1
      );
      pupil.addColorStop(0, rgba(palette.pupil, 1));
      pupil.addColorStop(1, rgba([7, 26, 58], 1));
      ctx.fillStyle = pupil;
      ctx.beginPath();
      traceSphericalDisc(ctx, fp, { lon: pupilLon, lat: pupilLat, ax: pupilAx, ay: pupilAy, samples: 32 });
      ctx.fill();

      // Catchlights: drawn with a minimum radius so they survive at 40px.
      const glintR = Math.max(pupilW * 0.36, 0.9 * px);
      const gapX = pupilW * 0.44;
      const gapY = pupilH * 0.45;
      const mainGlint = ctx.createRadialGradient(
        pupilCenter.x - gapX,
        pupilCenter.y - gapY,
        0,
        pupilCenter.x - gapX,
        pupilCenter.y - gapY,
        glintR * 1.15
      );
      mainGlint.addColorStop(0, "rgba(255, 255, 255, 1)");
      mainGlint.addColorStop(0.62, "rgba(244, 252, 255, 0.96)");
      mainGlint.addColorStop(1, "rgba(214, 244, 255, 0)");
      ctx.fillStyle = mainGlint;
      ctx.beginPath();
      ctx.arc(pupilCenter.x - gapX, pupilCenter.y - gapY, glintR * 1.15, 0, TAU);
      ctx.fill();

      ctx.fillStyle = "rgba(236, 250, 255, 0.84)";
      ctx.beginPath();
      ctx.arc(pupilCenter.x + gapX, pupilCenter.y + gapY, glintR * 0.42, 0, TAU);
      ctx.fill();

      // Top-lid shading across sclera + iris so the eye sits *under* the glass.
      const lid = ctx.createLinearGradient(0, top.y, 0, lerp(top.y, bottom.y, 0.58));
      lid.addColorStop(0, "rgba(5, 24, 66, 0.5)");
      lid.addColorStop(0.55, "rgba(7, 28, 72, 0.16)");
      lid.addColorStop(1, "rgba(7, 28, 72, 0)");
      ctx.fillStyle = lid;
      ctx.fillRect(center.x - radius * 0.6, top.y - 4, radius * 1.2, bottom.y - top.y + 8);

      // Glassy lens sheen along the upper-left of the eye.
      const sheen = ctx.createLinearGradient(
        center.x - radius * 0.28,
        top.y,
        center.x + radius * 0.1,
        bottom.y
      );
      sheen.addColorStop(0, "rgba(255, 255, 255, 0.24)");
      sheen.addColorStop(0.45, "rgba(255, 255, 255, 0.04)");
      sheen.addColorStop(1, "rgba(160, 231, 255, 0.16)");
      ctx.fillStyle = sheen;
      ctx.fillRect(center.x - radius * 0.6, top.y - 4, radius * 1.2, bottom.y - top.y + 8);

      ctx.restore(); // end eye clip

      // Curved ink outline around the sclera cap.
      ctx.strokeStyle = palette.outline;
      ctx.lineWidth = outlineWidth;
      ctx.lineJoin = "round";
      ctx.beginPath();
      traceSphericalDisc(ctx, fp, {
        lon,
        lat,
        ax: EYE.ax * eyeWide,
        ay: EYE.ay * eyeWide,
        frown: blink,
      });
      ctx.stroke();

      if (!compact) {
        // Thin inner lens rim catches the top-left light.
        ctx.strokeStyle = "rgba(255, 255, 255, 0.34)";
        ctx.lineWidth = Math.max(0.012 * radius, 0.24 * px);
        ctx.beginPath();
        const rimStart = spherePoint(lon - EYE.ax * 0.62, lat + EYE.ay * 0.34, fp);
        const rimMid = spherePoint(lon - EYE.ax * 0.28, lat + EYE.ay * 0.68, fp);
        const rimEnd = spherePoint(lon + EYE.ax * 0.16, lat + EYE.ay * 0.78, fp);
        ctx.moveTo(rimStart.x, rimStart.y);
        ctx.quadraticCurveTo(rimMid.x, rimMid.y, rimEnd.x, rimEnd.y);
        ctx.stroke();
      }

      ctx.restore();
    }

    // --- Happy closed arcs (success): thick ∩ strokes curved over the sphere.
    if (happy > 0.012) {
      ctx.save();
      ctx.globalAlpha = happy;
      const points = sphericalArc(
        fp,
        lon,
        lat - 0.035,
        0.36,
        (u) => 0.025 * u * u + 0.35 * Math.cos((u * Math.PI) / 2),
        28
      );
      const baseWidth = Math.max(0.086 * radius, 1.15 * px);
      const widthAt = (t: number) => baseWidth * (0.62 + 0.38 * Math.pow(Math.sin(Math.PI * t), 0.45));

      if (!compact) {
        strokeTaperedPolyline(
          ctx,
          points.map((point) => ({ x: point.x + 1.4, y: point.y + 2.8 })),
          widthAt,
          "rgba(2, 10, 30, 0.28)"
        );
      }
      strokeTaperedPolyline(ctx, points, widthAt, rgba(palette.brow, 1));
      if (!compact) {
        strokeTaperedPolyline(
          ctx,
          points.map((point) => ({ x: point.x - 0.5, y: point.y - baseWidth * 0.24 })),
          (t) => widthAt(t) * 0.24,
          rgba(palette.browHighlight, 0.36)
        );
      }
      ctx.restore();
    }
  }
}

function drawBrows(
  ctx: CanvasRenderingContext2D,
  fp: FaceProjector,
  palette: PolyPalette,
  pose: PolyPose,
  radius: number,
  px: number,
  compact: boolean
) {
  const baseLat = EYE.lat + EYE.ay + 0.15;
  const halfLon = 0.225;

  for (const side of [-1, 1] as const) {
    const lonCenter = side * 0.405;
    const raise = side < 0 ? pose.browLeft : pose.browRight;
    const tilt = pose.browTilt;
    const points = sphericalArc(
      fp,
      lonCenter,
      baseLat + raise,
      halfLon,
      (u) => 0.052 * (1 - u * u) + tilt * u,
      18
    );
    const baseWidth = Math.max(0.084 * radius, 1.1 * px);
    const widthAt = (t: number) => baseWidth * (0.56 + 0.44 * Math.pow(Math.sin(Math.PI * t), 0.45));

    if (!compact) {
      ctx.save();
      ctx.globalAlpha = 0.3;
      strokeTaperedPolyline(
        ctx,
        points.map((point) => ({ x: point.x + 1.2, y: point.y + 3.1 })),
        widthAt,
        rgba([1, 8, 28], 1)
      );
      ctx.restore();
    }
    strokeTaperedPolyline(ctx, points, widthAt, rgba(palette.brow, 1));
    if (!compact) {
      strokeTaperedPolyline(
        ctx,
        points.map((point) => ({ x: point.x - 0.4, y: point.y - baseWidth * 0.25 })),
        (t) => widthAt(t) * 0.24,
        rgba(palette.browHighlight, 0.38)
      );
    }
  }
}

function drawMouth(
  ctx: CanvasRenderingContext2D,
  fp: FaceProjector,
  palette: PolyPalette,
  pose: PolyPose,
  radius: number,
  px: number,
  compact: boolean
) {
  const latMouth = -0.39;
  const open = clamp(pose.mouthOpen, 0, 1);
  const round = clamp(pose.mouthO, 0, 1) * (1 - open);
  const lineAlpha = clamp(1 - open - round, 0, 1);

  // Idle: soft curved smile.
  if (lineAlpha > 0.012 && pose.blink < 0.9) {
    ctx.save();
    ctx.globalAlpha = lineAlpha;
    const points = sphericalArc(fp, 0, latMouth, 0.186, (u) => -0.042 + 0.088 * u * u, 22);
    const widths = points.map((_, i) => {
      const u = (i / (points.length - 1)) * 2 - 1;
      return Math.pow(Math.cos((u * Math.PI) / 2), 0.5);
    });
    const baseWidth = Math.max(0.05 * radius, 0.95 * px);
    const widthAt = (t: number) => {
      const idx = Math.min(widths.length - 1, Math.round(t * (widths.length - 1)));
      return baseWidth * (0.48 + 0.52 * widths[idx]);
    };
    if (!compact) {
      ctx.save();
      ctx.globalAlpha = lineAlpha * 0.28;
      strokeTaperedPolyline(
        ctx,
        points.map((point) => ({ x: point.x + 1.1, y: point.y + 2.8 })),
        widthAt,
        rgba([1, 8, 28], 1)
      );
      ctx.restore();
    }
    strokeTaperedPolyline(ctx, points, widthAt, rgba(palette.mouthInside, 1));
    ctx.restore();
  }

  // Thinking: small "o".
  if (round > 0.012) {
    ctx.save();
    ctx.globalAlpha = round;
    const center = spherePoint(0.02, latMouth - 0.035, fp);
    const ax = 0.054;
    const ay = 0.068;
    ctx.beginPath();
    traceSphericalDisc(ctx, fp, { lon: 0.02, lat: latMouth - 0.035, ax, ay, samples: 24 });
    const hole = ctx.createRadialGradient(center.x, center.y - ay * fp.radius * 0.3, 1, center.x, center.y, ay * fp.radius * 1.1);
    hole.addColorStop(0, rgba([2, 10, 28], 1));
    hole.addColorStop(1, rgba(palette.mouthInside, 1));
    ctx.fillStyle = hole;
    ctx.fill();
    ctx.strokeStyle = rgba(palette.mouthInside, 0.95);
    ctx.lineWidth = Math.max(0.028 * radius, 0.6 * px);
    ctx.stroke();

    // Tiny lower lip glint.
    if (!compact) {
      ctx.strokeStyle = rgba(palette.mouthGlow, 0.46);
      ctx.lineWidth = Math.max(0.014 * radius, 0.3 * px);
      ctx.beginPath();
      ctx.arc(center.x, center.y, ay * fp.radius * 0.74, Math.PI * 0.18, Math.PI * 0.82);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Success: open crescent smile with a cool inner glow.
  if (open > 0.012) {
    ctx.save();
    ctx.globalAlpha = open;
    const depth = 0.138 * open;
    const topPts: Vec2[] = [];
    const bottomPts: Vec2[] = [];
    const samples = 24;
    for (let i = 0; i <= samples; i++) {
      const u = lerp(-1, 1, i / samples);
      const lon = u * 0.235;
      const topLat = latMouth - 0.008 + 0.062 * u * u;
      const bottomLat = topLat - depth * Math.pow(Math.max(0, 1 - u * u), 0.62);
      const topPoint = spherePoint(lon, topLat, fp);
      const bottomPoint = spherePoint(lon, bottomLat, fp);
      topPts.push({ x: topPoint.x, y: topPoint.y });
      bottomPts.push({ x: bottomPoint.x, y: bottomPoint.y });
    }

    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y);
    for (let i = 1; i < topPts.length; i++) ctx.lineTo(topPts[i].x, topPts[i].y);
    for (let i = bottomPts.length - 1; i >= 0; i--) ctx.lineTo(bottomPts[i].x, bottomPts[i].y);
    ctx.closePath();

    const topY = Math.min(...topPts.map((p) => p.y));
    const bottomY = Math.max(...bottomPts.map((p) => p.y));
    const interior = ctx.createLinearGradient(0, topY, 0, bottomY);
    interior.addColorStop(0, rgba([2, 12, 32], 1));
    interior.addColorStop(0.58, rgba(palette.mouthInside, 1));
    interior.addColorStop(1, rgba(mixRgb(palette.mouthInside, palette.mouthGlow, 0.42), 1));
    ctx.fillStyle = interior;
    ctx.fill();

    if (!compact) {
      ctx.save();
      ctx.clip();
      const center = spherePoint(0, latMouth - 0.085, fp);
      const tongue = ctx.createRadialGradient(
        center.x,
        center.y + radius * 0.055,
        1,
        center.x,
        center.y + radius * 0.055,
        radius * 0.15
      );
      tongue.addColorStop(0, rgba(palette.mouthGlow, 0.55));
      tongue.addColorStop(1, rgba(palette.mouthGlow, 0));
      ctx.fillStyle = tongue;
      ctx.fillRect(center.x - radius * 0.3, center.y - radius * 0.1, radius * 0.6, radius * 0.3);
      ctx.restore();
    }

    ctx.strokeStyle = palette.outline;
    ctx.lineWidth = Math.max(0.028 * radius, 0.7 * px);
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.restore();
  }
}

function drawFace(
  ctx: CanvasRenderingContext2D,
  radius: number,
  palette: PolyPalette,
  pose: PolyPose,
  px: number,
  compact: boolean
) {
  const body: Euler = {
    x:
      pose.pointerY * 0.06 +
      Math.sin(pose.clock * 0.31) * 0.026 * pose.float +
      pose.lookY * 0.026,
    y:
      pose.pointerX * 0.115 +
      Math.sin(pose.clock * 0.24) * 0.05 * pose.float +
      pose.lookX * 0.042,
    z: Math.sin(pose.clock * 0.2) * 0.02 * pose.float,
  };
  const fp: FaceProjector = { radius: radius * 0.962, body };

  drawBrows(ctx, fp, palette, pose, radius, px, compact);
  drawEyes(ctx, fp, palette, pose, radius, px, compact);
  drawMouth(ctx, fp, palette, pose, radius, px, compact);
}

/* -------------------------------------------------------------------------- */
/*  Icosahedral node cage                                                      */
/* -------------------------------------------------------------------------- */

function cubicOut(t: number) {
  return 1 - Math.pow(1 - clamp(t, 0, 1), 3);
}

function drawCage(
  ctx: CanvasRenderingContext2D,
  center: Vec2,
  radius: number,
  palette: PolyPalette,
  pose: PolyPose,
  px: number,
  compact: boolean,
  front: boolean
) {
  const yaw = -0.52 - pose.orbitAngle * 0.72;
  const rotation: Euler = {
    x: 0.3 + Math.sin(pose.clock * 0.27 + 0.7) * 0.08 * pose.float + pose.pointerY * 0.04,
    y: yaw + pose.pointerX * 0.05,
    z: 0.14 + Math.sin(pose.clock * 0.21 + 1.3) * 0.08 * pose.float,
  };
  const cageScale = 1 - 0.24 * pose.minimized;
  const cageR = R_BASE * 1.34 * cageScale;
  const nodes = POLY_CAGE.nodes.map((node) => {
    const p = rotate3(node, rotation);
    return {
      x: center.x + p.x * cageR,
      y: center.y - p.y * cageR,
      z: p.z,
    };
  });

  const edgeWidth = Math.max(1.2, (compact ? 0.5 : 0.42) * px);
  const edgeAlpha = (front ? 0.48 : 0.16) * (0.86 + 0.14 * clamp(pose.pulse, 0.6, 2));
  ctx.save();
  ctx.lineCap = "round";
  for (let i = 0; i < POLY_CAGE.edges.length; i++) {
    const [a, b] = POLY_CAGE.edges[i];
    const na = nodes[a];
    const nb = nodes[b];
    const avgZ = (na.z + nb.z) / 2;
    const isFront = avgZ >= 0;
    if (isFront !== front) continue;
    const depthAlpha = front ? 0.55 + 0.45 * smoothstep(0, 0.8, avgZ) : 0.65 + 0.35 * smoothstep(0, -0.8, avgZ);

    ctx.strokeStyle = rgba(palette.cageEdge, edgeAlpha * depthAlpha);
    ctx.lineWidth = edgeWidth;
    ctx.beginPath();
    ctx.moveTo(na.x, na.y);
    ctx.lineTo(nb.x, nb.y);
    ctx.stroke();

    if (front && !compact && i % 2 === 0) {
      // Travelling signal pulse along every other front edge.
      const t = fract(POLY_CAGE.phases[i] + pose.orbitAngle * 0.55);
      if (t > 0.08 && t < 0.92) {
        const pulseX = lerp(na.x, nb.x, t);
        const pulseY = lerp(na.y, nb.y, t);
        const fade = Math.sin(Math.PI * ((t - 0.08) / 0.84));
        const pulseR = Math.max(2.3, 0.36 * px) * (0.8 + 0.2 * fade);
        ctx.fillStyle = rgba(palette.nodeCore, 0.84 * fade);
        ctx.beginPath();
        ctx.arc(pulseX, pulseY, pulseR, 0, TAU);
        ctx.fill();
        ctx.fillStyle = rgba(palette.cageGlow, 0.2 * fade);
        ctx.beginPath();
        ctx.arc(pulseX, pulseY, pulseR * 2.7, 0, TAU);
        ctx.fill();
      }
    }
  }

  // Crisp glowing vertices.
  const baseNodeR = Math.max(3.7, (compact ? 1.2 : 0.85) * px);
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const isFront = node.z >= 0;
    if (isFront !== front) continue;
    const twinkle = 0.68 + 0.32 * Math.sin(pose.clock * 1.7 * (0.6 + 0.4 * pose.pulse) + POLY_CAGE.phases[i] * TAU);
    const depth = front ? 0.55 + 0.45 * smoothstep(-0.05, 0.7, node.z) : 0.5 + 0.25 * smoothstep(-0.1, -0.8, node.z);
    const r = baseNodeR * (0.82 + 0.18 * twinkle) * (front ? 1 : 0.82);
    const glowR = r * (compact ? 3.6 : 5.2);

    const glow = ctx.createRadialGradient(node.x, node.y, r * 0.25, node.x, node.y, glowR);
    glow.addColorStop(0, rgba(palette.cageGlow, (front ? 0.58 : 0.24) * depth * twinkle));
    glow.addColorStop(0.45, rgba(palette.cageGlow, (front ? 0.22 : 0.08) * depth * twinkle));
    glow.addColorStop(1, rgba(palette.cageGlow, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(node.x, node.y, glowR, 0, TAU);
    ctx.fill();

    ctx.fillStyle = rgba(palette.nodeCore, (front ? 0.96 : 0.46) * depth);
    ctx.beginPath();
    ctx.arc(node.x, node.y, r, 0, TAU);
    ctx.fill();

    if (front && !compact) {
      // Pin-point highlight in the middle of each vertex (icy on light tiles so
      // the deeper blue vertex body still carries the contrast).
      ctx.fillStyle =
        palette === PALETTES.light ? "rgba(196, 237, 255, 0.86)" : "rgba(255, 255, 255, 0.92)";
      ctx.beginPath();
      ctx.arc(
        node.x - r * 0.18,
        node.y - r * 0.18,
        r * (palette === PALETTES.light ? 0.32 : 0.44),
        0,
        TAU
      );
      ctx.fill();
    }
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/*  Tapered orbital trajectories                                               */
/* -------------------------------------------------------------------------- */

interface OrbitConfig {
  radius: number;
  arc: number;
  start: number;
  speed: number;
  peakWidth: number;
  tiltX: number;
  tiltY: number;
  tiltZ: number;
  wobblePhase: number;
  alpha: number;
  glow: number;
  depth: number;
  beadAt: number;
}

const ORBITS: OrbitConfig[] = [
  {
    // Main sweep: negative tiltX puts the z > 0 half below the eyes, so the
    // bright ribbon hugs the lower cheek while the tail arcs behind the core.
    radius: 1.66,
    arc: Math.PI * 1.46,
    start: 2.62,
    speed: 1,
    peakWidth: 6.6,
    tiltX: -1.04,
    tiltY: 0.2,
    tiltZ: -0.3,
    wobblePhase: 0.3,
    alpha: 0.96,
    glow: 0.62,
    depth: 0.1,
    beadAt: 0.04,
  },
  {
    // Thinner outer orbit leaning the other way, mostly a rear halo plus a
    // front lower-right return.
    radius: 1.82,
    arc: Math.PI * 1.04,
    start: 2.9,
    speed: -0.72,
    peakWidth: 4.3,
    tiltX: -0.64,
    tiltY: 0.4,
    tiltZ: 0.64,
    wobblePhase: 2.1,
    alpha: 0.76,
    glow: 0.34,
    depth: -0.05,
    beadAt: 0.055,
  },
];

interface OrbitSample {
  x: number;
  y: number;
  z: number;
  t: number;
  width: number;
}

function buildOrbitSamples(
  config: OrbitConfig,
  radius: number,
  palette: PolyPalette,
  pose: PolyPose,
  px: number,
  cssSize: number
): OrbitSample[] {
  const samples = 86;
  const orbitScale = 1 - 0.08 * pose.minimized;
  const ro = config.radius * radius * orbitScale;
  const pretzel = Math.sin(pose.clock * 0.17 + config.wobblePhase) * 0.07 * (0.35 + 0.65 * pose.float);
  const rotation: Euler = {
    x: config.tiltX + pose.pointerY * 0.035 + pretzel * 0.6,
    y: config.tiltY + pose.pointerX * 0.045 - pretzel * 0.8,
    z: config.tiltZ + Math.sin(pose.clock * 0.14 + config.wobblePhase) * 0.08 * pose.float,
  };
  const baseAngle = pose.orbitAngle * config.speed + config.start;
  const minPeak = Math.max(config.peakWidth, (cssSize <= 64 ? 1.3 : cssSize <= 128 ? 0.95 : 0.5) * px);

  const out: OrbitSample[] = [];
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const angle = baseAngle + t * config.arc;
    const local: Vec3 = { x: Math.cos(angle) * ro, y: Math.sin(angle) * ro, z: 0 };
    const p = rotate3(local, rotation);
    const taper = Math.pow(Math.max(0, Math.sin(Math.PI * t)), 0.72);
    const glowProfile = 0.78 + 0.22 * Math.sin(Math.PI * t);
    out.push({
      x: CX + p.x,
      y: CY - p.y,
      z: p.z / ro + (palette === PALETTES.light ? 0 : 0),
      t,
      width: Math.max(config.peakWidth, minPeak) * taper * glowProfile,
    });
  }
  return out;
}

function orbitColorAt(config: OrbitConfig, palette: PolyPalette, t: number): Rgb {
  const peak = smoothstep(0.08, 0.46, t) * (1 - smoothstep(0.62, 1, t) * 0.72);
  const base = mixRgb(palette.orbitHead, palette.orbitMid, peak);
  return mixRgb(base, palette.orbitTail, smoothstep(0.7, 1, t) * 0.45);
}

function traceOrbitRibbon(
  ctx: CanvasRenderingContext2D,
  samples: OrbitSample[],
  start: number,
  end: number,
  totalSegments: number,
  widthMultiplier: number
) {
  const left: Vec2[] = [];
  const right: Vec2[] = [];
  let peakWidth = 0;

  for (let i = start; i <= end; i++) {
    const previous = samples[Math.max(start, i - 1)];
    const next = samples[Math.min(end, i + 1)];
    let tx = next.x - previous.x;
    let ty = next.y - previous.y;
    const length = Math.hypot(tx, ty);
    if (length < 0.0001) {
      tx = 1;
      ty = 0;
    } else {
      tx /= length;
      ty /= length;
    }
    // Ease the ribbon's width down near depth-crossing cuts (but never at the
    // arc's own tips, which already taper to zero naturally).
    let boundary = 1;
    if (start > 0) boundary *= 0.45 + 0.55 * smoothstep(0, 7, i - start);
    if (end < totalSegments) boundary *= 0.45 + 0.55 * smoothstep(0, 7, end - i);
    const width = samples[i].width * widthMultiplier * boundary;
    peakWidth = Math.max(peakWidth, width);
    const half = width / 2;
    const nx = -ty;
    const ny = tx;
    left.push({ x: samples[i].x + nx * half, y: samples[i].y + ny * half });
    right.push({ x: samples[i].x - nx * half, y: samples[i].y - ny * half });
  }

  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);
  for (let i = 1; i < left.length; i++) ctx.lineTo(left[i].x, left[i].y);
  for (let i = right.length - 1; i >= 0; i--) ctx.lineTo(right[i].x, right[i].y);
  ctx.closePath();
  return peakWidth;
}

function drawOrbitPass(
  ctx: CanvasRenderingContext2D,
  config: OrbitConfig,
  samples: OrbitSample[],
  palette: PolyPalette,
  pose: PolyPose,
  px: number,
  compact: boolean,
  front: boolean
) {
  const totalSegments = samples.length - 1;
  const depthOffset = config.depth;
  const energy = clamp(pose.glow, 0.55, 1.25);

  // Group contiguous segments on this side of the core into ribbon runs.
  const runs: { start: number; end: number; depth: number }[] = [];
  let runStart = -1;
  let depthSum = 0;
  let depthCount = 0;
  for (let i = 0; i < totalSegments; i++) {
    const midZ = (samples[i].z + samples[i + 1].z) / 2 + depthOffset;
    const matches = midZ >= 0 === front;
    if (matches) {
      if (runStart < 0) {
        runStart = i;
        depthSum = 0;
        depthCount = 0;
      }
      depthSum += midZ;
      depthCount++;
    }
    if ((!matches || i === totalSegments - 1) && runStart >= 0) {
      const endSegment = matches && i === totalSegments - 1 ? i : i - 1;
      runs.push({ start: runStart, end: endSegment + 1, depth: depthSum / Math.max(1, depthCount) });
      runStart = -1;
    }
  }

  ctx.save();
  ctx.globalCompositeOperation = palette === PALETTES.light ? "source-over" : "lighter";
  ctx.lineJoin = "round";

  for (const run of runs) {
    const depthFade = front
      ? 0.74 + 0.26 * smoothstep(0, 0.72, run.depth)
      : 0.46 + 0.26 * smoothstep(0, -0.82, run.depth);
    const fade = depthFade * (front ? 1 : 0.82);
    const first = samples[run.start];
    const last = samples[run.end];

    // Bloom halo: same ribbon shape, inflated.
    if (!compact) {
      traceOrbitRibbon(ctx, samples, run.start, run.end, totalSegments, 1 + (3.4 + config.glow * 2.6));
      ctx.globalAlpha = (front ? 0.13 : 0.06) * config.glow * energy * fade;
      ctx.fillStyle = rgba(palette.orbitGlow, 1);
      ctx.fill();
    }

    // Glass tube: a single filled ribbon per run so overlapping caps can never
    // bead along the thin sections.
    traceOrbitRibbon(ctx, samples, run.start, run.end, totalSegments, front ? 1 : 0.68);
    const gradient = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
    const stops = 8;
    for (let k = 0; k <= stops; k++) {
      const t = lerp(first.t, last.t, k / stops);
      gradient.addColorStop(k / stops, rgba(orbitColorAt(config, palette, t), 1));
    }
    ctx.globalAlpha = config.alpha * fade;
    ctx.fillStyle = gradient;
    ctx.fill();

    // Specular centre line, clipped to the ribbon so it cannot spill over the
    // tapered edges.
    if (front && !compact) {
      ctx.save();
      ctx.clip();
      const sheen = ctx.createLinearGradient(first.x, first.y, last.x, last.y);
      sheen.addColorStop(0, "rgba(236, 252, 255, 0)");
      sheen.addColorStop(0.22, "rgba(236, 252, 255, 0.34)");
      sheen.addColorStop(0.5, "rgba(255, 255, 255, 0.74)");
      sheen.addColorStop(0.74, "rgba(236, 252, 255, 0.3)");
      sheen.addColorStop(1, "rgba(236, 252, 255, 0)");
      let widthSum = 0;
      for (let i = run.start; i <= run.end; i++) widthSum += samples[i].width;
      const averageWidth = widthSum / (run.end - run.start + 1);
      ctx.globalAlpha = fade;
      ctx.strokeStyle = sheen;
      ctx.lineWidth = Math.max(0.55 * px, averageWidth * 0.3);
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(samples[run.start].x, samples[run.start].y);
      for (let i = run.start + 1; i <= run.end; i++) ctx.lineTo(samples[i].x, samples[i].y);
      ctx.stroke();
      ctx.restore();
    }
  }
  ctx.restore();

  // Glowing bead marking the leading tip (sits where the tapered ribbon is
  // already almost transparent, so it reads as a crisp vertex, not a cap).
  const beadIndex = Math.min(totalSegments, Math.floor(config.beadAt * totalSegments));
  const beadSample = samples[beadIndex];
  const beadFront = beadSample.z + depthOffset >= 0;
  if (beadFront === front) {
    const depthFade = front ? 0.82 + 0.18 * smoothstep(0, 0.75, beadSample.z) : 0.5;
    const beadR = Math.max(config.peakWidth * 0.66, (compact ? 1.0 : 0.7) * px);
    const haloR = beadR * 5.4;
    ctx.save();
    const halo = ctx.createRadialGradient(beadSample.x, beadSample.y, beadR * 0.25, beadSample.x, beadSample.y, haloR);
    halo.addColorStop(0, rgba(palette.bead, 0.88 * depthFade));
    halo.addColorStop(0.34, rgba(palette.orbitGlow, 0.4 * config.glow * depthFade));
    halo.addColorStop(1, rgba(palette.orbitGlow, 0));
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(beadSample.x, beadSample.y, haloR, 0, TAU);
    ctx.fill();

    ctx.fillStyle = rgba(palette.bead, 0.98 * depthFade);
    ctx.beginPath();
    ctx.arc(beadSample.x, beadSample.y, beadR, 0, TAU);
    ctx.fill();
    ctx.restore();
  }
}

/* -------------------------------------------------------------------------- */
/*  Sparkles + success burst                                                   */
/* -------------------------------------------------------------------------- */

const SPARKLES: { x: number; y: number; r: number; phase: number; alpha: number }[] = [
  { x: -1.72, y: -1.0, r: 0.038, phase: 0.4, alpha: 0.82 },
  { x: 1.54, y: -1.38, r: 0.032, phase: 2.2, alpha: 0.66 },
  { x: 1.66, y: 0.86, r: 0.034, phase: 4.3, alpha: 0.8 },
  { x: -1.32, y: 1.42, r: 0.03, phase: 1.3, alpha: 0.6 },
  { x: 0.68, y: -1.74, r: 0.026, phase: 5.1, alpha: 0.72 },
  { x: -1.82, y: 0.52, r: 0.026, phase: 3.2, alpha: 0.56 },
];

function drawSparkles(
  ctx: CanvasRenderingContext2D,
  radius: number,
  palette: PolyPalette,
  pose: PolyPose,
  px: number,
  compact: boolean
) {
  const scale = (radius / R_BASE) * (1 - 0.14 * pose.minimized);
  const list = compact ? SPARKLES.slice(0, 3) : SPARKLES;
  ctx.save();
  for (const spark of list) {
    const x = CX + spark.x * radius * scale;
    const y = CY + spark.y * radius * scale;
    const twinkle = 0.5 + 0.5 * Math.sin(pose.clock * 1.25 * (0.7 + 0.3 * pose.pulse) + spark.phase);
    const alpha = spark.alpha * (0.34 + 0.66 * twinkle);
    const r = Math.max(spark.r * radius, (compact ? 0.7 : 0.55) * px);
    const glow = ctx.createRadialGradient(x, y, 0, x, y, r * 4.2);
    glow.addColorStop(0, rgba(palette.spark, alpha));
    glow.addColorStop(0.3, rgba(palette.orbitGlow, alpha * 0.34));
    glow.addColorStop(1, rgba(palette.orbitGlow, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, r * 4.2, 0, TAU);
    ctx.fill();

    ctx.fillStyle = rgba([244, 253, 255], alpha);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();

    if (!compact && spark.r > 0.03) {
      // Tiny four-point glint on the larger motes.
      ctx.strokeStyle = rgba(palette.spark, alpha * 0.55);
      ctx.lineWidth = Math.max(1.1, 0.3 * px);
      ctx.lineCap = "round";
      const l = r * 2.6;
      ctx.beginPath();
      ctx.moveTo(x - l, y);
      ctx.lineTo(x + l, y);
      ctx.moveTo(x, y - l);
      ctx.lineTo(x, y + l);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function drawCelebration(
  ctx: CanvasRenderingContext2D,
  radius: number,
  palette: PolyPalette,
  pose: PolyPose,
  px: number,
  compact: boolean
) {
  if (pose.celebrateAge < 0 || pose.celebrateAge > 1.3) return;
  const u = clamp(pose.celebrateAge / 1.25, 0, 1);
  const eased = cubicOut(u);
  const alpha = Math.pow(1 - u, 1.25);

  ctx.save();
  // Expanding refractive ring.
  const ringR = radius * (1.16 + 0.56 * eased);
  ctx.strokeStyle = rgba(palette.orbitMid, 0.5 * alpha);
  ctx.lineWidth = Math.max(radius * 0.026 * (1 - u * 0.5), 0.8 * px);
  ctx.beginPath();
  ctx.arc(CX, CY, ringR, 0, TAU);
  ctx.stroke();

  ctx.globalCompositeOperation = palette === PALETTES.light ? "source-over" : "lighter";
  const count = compact ? 8 : 14;
  for (let i = 0; i < count; i++) {
    const seed = fract(Math.sin(i * 12.9898 + 7.31) * 43758.5453);
    const angle = (i / count) * TAU + seed * 0.7 - 0.4;
    const startR = radius * (0.86 + seed * 0.12);
    const travel = radius * (0.55 + seed * 0.62) * (i % 3 === 0 ? 1.18 : 1);
    const drift = Math.sin(angle * 2 + i) * 8 * eased;
    const x = CX + Math.cos(angle) * (startR + travel * eased) + drift;
    const y = CY + Math.sin(angle) * (startR + travel * eased) * 0.92 + radius * 0.14 * eased * eased;
    const size = Math.max(radius * (0.018 + 0.03 * seed) * (1 - u * 0.45), 0.65 * px);
    const particleAlpha = alpha * (0.55 + 0.45 * seed);

    const glow = ctx.createRadialGradient(x, y, 0, x, y, size * 3.4);
    glow.addColorStop(0, rgba([242, 253, 255], particleAlpha));
    glow.addColorStop(0.35, rgba(palette.orbitMid, particleAlpha * 0.5));
    glow.addColorStop(1, rgba(palette.orbitGlow, 0));
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, size * 3.4, 0, TAU);
    ctx.fill();

    if (i % 4 === 0 && !compact) {
      ctx.strokeStyle = rgba([226, 249, 255], particleAlpha);
      ctx.lineWidth = Math.max(1.2, 0.3 * px);
      ctx.lineCap = "round";
      const l = size * 3.1;
      ctx.beginPath();
      ctx.moveTo(x - l, y);
      ctx.lineTo(x + l, y);
      ctx.moveTo(x, y - l);
      ctx.lineTo(x, y + l);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/* -------------------------------------------------------------------------- */
/*  Public draw entry                                                          */
/* -------------------------------------------------------------------------- */

export function drawPoly({
  ctx,
  cssSize,
  dpr,
  theme,
  backdrop,
  state,
  pose,
}: DrawPolyOptions): void {
  const palette = PALETTES[theme];
  const safeCssSize = Math.max(16, cssSize);
  const px = SIZE / safeCssSize;
  const compact = safeCssSize < 72;

  // Clear in device space, then draw in the 512-unit virtual square.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, Math.ceil(safeCssSize * dpr), Math.ceil(safeCssSize * dpr));
  const scale = (safeCssSize * dpr) / SIZE;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);

  if (backdrop) drawBackdrop(ctx, palette);

  const radius = R_BASE * (1 - 0.24 * clamp(pose.minimized, 0, 1));
  const haloEnergy = clamp(pose.glow, 0.5, 1.25) * (state === "thinking" ? 1.06 : 1);

  drawHalo(ctx, CX, CY, radius, palette, haloEnergy);

  // Pre-build orbit samples once; each pass draws only its depth half.
  const orbitSamples = ORBITS.map((config) =>
    buildOrbitSamples(config, radius, palette, pose, px, safeCssSize)
  );

  // 1. Orbits passing behind the core.
  for (let i = 0; i < ORBITS.length; i++) {
    drawOrbitPass(ctx, ORBITS[i], orbitSamples[i], palette, pose, px, compact, false);
  }

  // 2. Back half of the node cage.
  drawCage(ctx, { x: CX, y: CY }, radius, palette, pose, px, compact, false);

  // 3. Faceted glass core (inner refraction → facets → speculars → rim).
  const float = pose.float;
  const coreRot: Euler = {
    x:
      -0.2 +
      Math.sin(pose.clock * 0.17) * 0.13 * float +
      pose.pointerY * 0.055 +
      Math.sin(pose.orbitAngle * 0.23) * 0.03,
    y:
      0.42 +
      Math.sin(pose.clock * 0.21) * 0.36 * (0.35 + 0.65 * float) +
      pose.pointerX * 0.08,
    z: Math.sin(pose.clock * 0.13 + 0.6) * 0.11 * float,
  };
  const coreFrame = projectCore(coreRot, radius);
  drawCore(ctx, radius, coreFrame, coreRot, palette, pose, px, compact);

  // 4. Face mapped onto the front hemisphere.
  drawFace(ctx, radius, palette, pose, px, compact);

  // 5. Front half of the cage.
  drawCage(ctx, { x: CX, y: CY }, radius, palette, pose, px, compact, true);

  // 6. Orbits sweeping across the front.
  for (let i = 0; i < ORBITS.length; i++) {
    drawOrbitPass(ctx, ORBITS[i], orbitSamples[i], palette, pose, px, compact, true);
  }

  // 7. Ambient sparkles + success celebration.
  drawSparkles(ctx, radius, palette, pose, px, compact);
  drawCelebration(ctx, radius, palette, pose, px, compact);

  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

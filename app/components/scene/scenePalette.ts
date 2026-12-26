/**
 * Shared palette for the two WebGL layers:
 *   - <ShaderBackground /> (fixed full-screen WebGL2 neural nebula)
 *   - <FlyingObjectLayer /> (Three.js neural core that travels the page)
 *
 * Keeping both in one module is what lets the background "evolve alongside"
 * the object: the object's active-project accent is fed back into the
 * background shader, and both layers switch theme from the same tokens.
 *
 * `a/b/c/d`, `starColor`, `networkTint` are raw 0..1 floats consumed directly
 * by the background fragment shader. The `object*` and `accents` entries are
 * CSS hex strings: Three converts them to linear working space, and
 * `hexToRgb` converts them for the raw shader.
 */

export type Rgb = [number, number, number];

export interface ScenePalette {
  a: Rgb; // nebula base
  b: Rgb; // nebula haze
  c: Rgb; // brand-blue field
  d: Rgb; // muted cyan
  starColor: Rgb;
  starIntensity: number;
  /** Base colour of the neural constellation drawn through the nebula. */
  networkTint: Rgb;

  // Flying neural core
  objectBase: string;
  objectHighlight: string;
  objectRim: string;
  objectArc: string;
  objectHaloStrength: number;

  // Per-project accents. The core, synapse nodes, edges, arcs and the
  // background constellation shift toward the active project's accent;
  // index 0 is the resting accent.
  accents: readonly string[];
}

export const SCENE_PALETTE: { light: ScenePalette; dark: ScenePalette } = {
  light: {
    a: [0.975, 0.978, 0.99], // paper
    b: [0.9, 0.94, 0.985], // cool haze
    c: [0.72, 0.82, 0.96], // soft brand-blue
    d: [0.42, 0.72, 0.82], // muted teal
    // Light mode keeps the airy feel: watercolor nebula and faint dust stars.
    starColor: [0.72, 0.8, 0.92],
    starIntensity: 0.14,
    // Deep enough to read as a delicate constellation on paper-coloured
    // fog without competing with body copy.
    networkTint: [0.3, 0.45, 0.8],

    objectBase: "#3f5f9e",
    objectHighlight: "#e6f0ff",
    objectRim: "#2563eb",
    objectArc: "#1e40af",
    objectHaloStrength: 0.24,

    // Azure → teal → violet; anchored to the site's brand / medium tokens so
    // the accents never drift outside the design system.
    accents: ["#2563eb", "#0e7490", "#6d28d9"],
  },
  dark: {
    a: [0.04, 0.05, 0.08], // near-black blue
    b: [0.06, 0.12, 0.25],
    c: [0.12, 0.32, 0.62], // brand-blue tint
    d: [0.05, 0.55, 0.65], // muted cyan
    // Dark mode is the showcase: luminous stars + neural field in deep blue.
    starColor: [0.92, 0.96, 1.0],
    starIntensity: 0.9,
    networkTint: [0.34, 0.6, 0.98],

    objectBase: "#2a3c78",
    objectHighlight: "#c7e0ff",
    objectRim: "#67e8f9",
    objectArc: "#a5b4fc",
    objectHaloStrength: 0.5,

    accents: ["#7fb2ff", "#5eead4", "#c4b5fd"],
  },
};

/** Parse `#rrggbb` into normalized 0..1 RGB floats. */
export function hexToRgb(hex: string): Rgb {
  const clean = hex.replace("#", "");
  const value =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean;
  const num = Number.parseInt(value, 16);
  if (!Number.isFinite(num)) return [1, 1, 1];
  return [((num >> 16) & 0xff) / 255, ((num >> 8) & 0xff) / 255, (num & 0xff) / 255];
}

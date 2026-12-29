/**
 * Shared palette for the two WebGL layers:
 *   - <ShaderBackground /> (fixed full-screen WebGL2 neural nebula)
 *   - <FlyingObjectLayer /> (Three.js neural core that travels the page)
 *
 * Keeping both in one module lets the background "evolve alongside" the
 * object: the object's active-project accent is fed back into the background
 * shader, and both layers switch theme from the same tokens.
 *
 * `a/b/c/d`, `starColor`, `networkTint` are raw 0..1 floats consumed directly
 * by the background fragment shader. The `object*` entries are CSS hex strings:
 * Three converts them to linear working space, and `hexToRgb` converts them
 * for the raw shader.
 *
 * Accents share one 12-slot OKLCH wheel (30° apart, starting at the brand
 * blue): Blogs hash a post slug into a slot, while Projects and Experience
 * walk the same sequence in list order, looping every 12 entries. Both light
 * and dark accents use the same hue progression with theme-specific
 * lightness/chroma so DOM accents, the flying core and the ambient shader
 * stay in sync.
 */

export type Rgb = [number, number, number];
export type SceneTheme = "light" | "dark";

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
  },
};

/**
 * Hue of slot 0 in OKLCH degrees — aligned with the brand blue
 * (#2563eb / #7fb2ff). Every next slot advances around the colour wheel.
 */
const ACCENT_BASE_HUE = 258;

/**
 * Shared accent wheel length: 12 slots × 30° = one full turn, then loop back
 * to blue. Blogs hash into it; Projects and Experience index it in order.
 */
export const ACCENT_MAX_CYCLE = 12;

/** Wrap any integer into a stable 0..ACCENT_MAX_CYCLE-1 wheel slot. */
export function normalizeAccentSlot(slot: number): number {
  const safe = Number.isFinite(slot) ? Math.trunc(slot) : 0;
  return ((safe % ACCENT_MAX_CYCLE) + ACCENT_MAX_CYCLE) % ACCENT_MAX_CYCLE;
}

/** Convert an OKLCH colour to a clamped sRGB hex string. */
function oklchToHex(lightness: number, chroma: number, hueDegrees: number): string {
  const hue = (hueDegrees * Math.PI) / 180;
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);

  const lRoot = lightness + 0.3963377774 * a + 0.2158037573 * b;
  const mRoot = lightness - 0.1055613458 * a - 0.0638541728 * b;
  const sRoot = lightness - 0.0894841775 * a - 1.291485548 * b;

  const l = lRoot * lRoot * lRoot;
  const m = mRoot * mRoot * mRoot;
  const s = sRoot * sRoot * sRoot;

  const linear = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];

  const encoded = linear.map((value) => {
    const v = Math.min(1, Math.max(0, value));
    const srgb = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
    const byte = Math.round(Math.min(1, Math.max(0, srgb)) * 255);
    return byte.toString(16).padStart(2, "0");
  });

  return `#${encoded.join("")}`;
}

/**
 * Accent hex for any wheel slot (blogs hash a slug into a slot; Projects and
 * Experience pass their list index). Slot 0 is the brand blue and the wheel
 * loops every `ACCENT_MAX_CYCLE` slots, so arbitrarily long lists keep cycling
 * the same sequence.
 */
export function accentHex(theme: SceneTheme, slot: number): string {
  const safeSlot = normalizeAccentSlot(slot);
  const hue = (ACCENT_BASE_HUE + safeSlot * (360 / ACCENT_MAX_CYCLE)) % 360;

  // OKLCH keeps every hue at a similar perceptual lightness; the dark theme
  // steps up in lightness and down in chroma so the accents glow instead of
  // vibrating on near-black.
  return theme === "dark" ? oklchToHex(0.78, 0.11, hue) : oklchToHex(0.56, 0.17, hue);
}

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

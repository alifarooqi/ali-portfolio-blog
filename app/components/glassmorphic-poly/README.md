# Glassmorphic Poly — Concept 1

Concept 1 (“Glassmorphic Poly”) from the mascot triptych, implemented as a
framework-agnostic-in-spirit React canvas component for alifarooqi.dev.

Poly is a self-illuminated blue-glass icosahedron with a Clippy-ish face mapped
onto its front hemisphere, a clean 12-node icosahedral cage and two tapered
orbital trajectories. It has four animation states — `idle`, `thinking`,
`success`, `minimized` — and a static `prefers-reduced-motion` fallback.

- **Lab / preview:** `/poly` (`app/poly/PolyLab.tsx`)
- **Component:** `app/components/glassmorphic-poly/GlassmorphicPoly.tsx`
- **State machine + motion table:** `polyMachine.ts`
- **Geometry:** `polyGeometry.ts` (`polyGeometry.test.ts`)
- **Canvas renderer:** `renderPoly.ts`
- **Styles:** `GlassmorphicPoly.scss`

No image, font or Three.js dependencies: the renderer is self-contained Canvas 2D
and uses only React from the host app.

## Usage

```tsx
import {
  GlassmorphicPoly,
  usePolyMachine,
} from "@/app/components/glassmorphic-poly";

// Uncontrolled: cycles nothing by itself; use `state` for app-driven changes.
<GlassmorphicPoly size={64} theme="dark" backdrop />

// Controlled with the exported state machine:
const poly = usePolyMachine("idle");
<GlassmorphicPoly
  size={64}
  state={poly.state}
  theme="dark"
  backdrop
  onStateChange={(next) => console.log(next)}
/>
<button onClick={() => poly.send("PROMPT")}>Ask Poly</button>
<button onClick={() => poly.send("SUCCEED")}>Task complete</button>
<button onClick={() => poly.send("MINIMIZE")}>Minimize</button>

// Standalone success toast that settles itself after 1.6s:
<GlassmorphicPoly size={48} defaultState="success" autoSettleMs={1600} backdrop />
```

### Props

| Prop | Type | Default | Notes |
| --- | --- | --- | --- |
| `size` | `number \| string` | `64` | Square CSS size. Numbers are px; strings may be `100%`, `4rem`, etc. |
| `state` | `PolyState` | — | Controlled state. Omit for uncontrolled use. |
| `defaultState` | `PolyState` | `"idle"` | Initial uncontrolled state. |
| `autoSettleMs` | `number` | `0` | Uncontrolled only: auto `SETTLE` from `success` after this delay. |
| `theme` | `"dark" \| "light"` | `"dark"` | Artwork palette. `"light"` is tuned for paper/light surfaces. |
| `backdrop` | `boolean` | `false` | Draws the rounded slate/paper tile + grid. Recommended at ≤72px. |
| `interactive` | `boolean` | `true` | Eyes, brows and face turn toward the pointer while idle. |
| `paused` | `boolean` | `false` | Renders the static canonical pose for the current state (same path as reduced motion). |
| `label` | `string \| null` | `"Poly, the glassmorphic portfolio assistant"` | `role="img"` label; pass `null` for purely decorative usage. |
| `className`, `style` | — | — | Forwarded to the square wrapper. |
| `onStateChange` | `(state: PolyState) => void` | — | Fires after mount whenever the effective state changes. |

The wrapper exposes `data-state`, `data-theme`, `data-backdrop`,
`data-motion="animated" | "reduced"` and `data-minimized` for test and CSS hooks.

### State machine

`polyReducer` is a pure, DOM-free reducer (`polyMachine.ts`). Invalid
transitions are no-ops (same object reference), so `useReducer` never re-renders
on a stray event.

| Event | From | To | Notes |
| --- | --- | --- | --- |
| `PROMPT` | `idle`, `success` | `thinking` | Ignored from `thinking` / `minimized`. |
| `RESOLVE` | `thinking` | `idle` | |
| `SUCCEED` | `idle`, `thinking`, `success` | `success` | Replays the celebration + increments `revision`, even if already successful. Ignored from `minimized`. |
| `SETTLE` | `success` | `idle` | |
| `MINIMIZE` | any non-minimized | `minimized` | Remembers `idle` / `thinking` / `success` in `restoreTo`. |
| `RESTORE` | `minimized` | `restoreTo` | |
| `RESET` | any | `idle` | Also resets `restoreTo` to `idle`. |

### Motion states

| State | Face | Orbit / cage | Transition behaviour |
| --- | --- | --- | --- |
| `idle` | Pointer-follow gaze (plus small idle wander), natural blink every 2.3–5.6 s (150 ms), relaxed brows, closed-smile arc. | `orbitRate 1` (0.62 rad/s phase), gentle float, `glow 0.9`, `pulse 1`. | Exponential smoothing (~6.5/s expression, ~5/s speed/float, ~4.4/s minimized). No snap on state change. |
| `thinking` | Gaze up-right `(+0.62, +0.56)` with small saccades, viewer-left brow lifts `+0.105 rad`, right brow lowers `−0.02 rad`, curious tilt `+0.11 rad`, mouth becomes a small “o”. | `orbitRate 2.1`, `pulse 1.75`, `glow 1.05`, float reduced to `0.4`. | Blink timer keeps running; orbits speed up smoothly. |
| `success` | Eyes crossfade into wide happy ∩ arcs, brows lift (`+0.06` / `+0.045 rad`), open smile with cyan inner glow. | `orbitRate 2.8` plus a decaying 55% burst; `pulse 2.2`, `glow 1.22`. | Every entry replays a 1.25 s one-shot: 14 spark particles (8 at compact sizes), 4-point glints and an expanding ring. |
| `minimized` | Neutral-soft brows, mouth line, calm gaze slightly below centre, blinks pause. | Core + face scale to 0.76×, cage to 0.76×, orbits to 0.92×, `orbitRate 0.45`, `pulse 0.65`, `glow 0.78`. | `RESTORE` resumes the remembered expression/state; layout around the component is up to the host. |

Transition timings: **idle → thinking** ~250 ms perceived (brows/eyes); **thinking
→ success** happy arcs ~200 ms + 1.25 s burst; **any → minimized** ~350 ms
scale-down. Transitions are interruptible in both directions because every
animated parameter chases its target instead of playing a locked timeline.

### Reduced motion

`usePrefersReducedMotion` subscribes to `(prefers-reduced-motion: reduce)`.
When it matches (or `paused` is true):

- no `requestAnimationFrame` loop and no pointer listeners are attached;
- a single canonical frame per state is painted (`staticPoseForState`), with
  deterministic orbit phase and no celebration burst;
- changing `state` repaints once (snap, no tween);
- SSR renders the same attributes (`data-motion="reduced"`) so hydration stays
  clean; the live canvas takes over after hydration only when motion is allowed.

## Rendering spec

### Canvas + coordinates

- Fixed 512 × 512 virtual square; backing store = `min(devicePixelRatio, 2.5) ×
  CSS size`; 40px and 420px use identical geometry.
- `px = 512 / cssSize` drives minimum widths in CSS pixels so details survive
  small sizes.
- `compact = cssSize < 72` drops non-essential strokes/glows and clamps hairlines.

### Geometry

| Part | Spec |
| --- | --- |
| Core | Subdivided icosahedron: 42 vertices / 80 facets, radially carved by ±3.6% for hand-cut facets; radius `R = 122` units at 512. |
| Eye placement | Spherical caps at longitude `±0.405 rad`, latitude `+0.048 rad`; angular radii `0.30 × 0.36 rad`. Boundary is traced in lon/lat and rotated by the body yaw/pitch/roll, so eyes foreshorten with the glass normal. |
| Iris / pupil | Iris `0.156 × 0.184 rad`; pupil `0.083 × 0.098 rad`; both slide on the cap with pointer gaze (`±0.34 / ±0.29` shift). |
| Brows | Tapered spherical arcs at `lat + 0.15 rad` above eye centres, with state-driven raise and `±tilt`; drop shadow + top highlight are painted in sphere space. |
| Mouth | Spherical arc smile; thinking swaps to a small “o”; success opens into a crescent with interior gradient. |
| Cage | 12 vertices / 30 edges at `1.34R`, slight ellipsoid squash (`1.025, 0.985, 0.945`), 1.2 CSS-px minimum edge, pulsing signal dots on front edges at full sizes. |
| Orbit 0 | Radius `1.66R`, arc `1.46π`, peak ribbon width `6.6` units, tilt `(-1.04, 0.20, -0.30)`. Negative tiltX keeps the z > 0 half below the face. |
| Orbit 1 | Radius `1.82R`, arc `1.04π`, peak width `4.3` units, tilt `(-0.64, 0.40, 0.64)`, reverse direction. |
| Trajectory shape | One closed filled ribbon per depth run: normal offsets from the centre line, `sin(πt)^0.72` taper at both tips, softened at z = 0 crossings, bloom ribbon + specular centre line clipped to the ribbon. No end-caps, no segmented strokes. |
| Beads | One deep-blue/icy bead at `t ≈ 0.04` / `0.055` on each orbit, with radial halo — reads as a crisp orbital vertex, not a ribbon cap. |

### Palette tokens

| Token | Dark theme | Light theme |
| --- | --- | --- |
| Tile | `#12263F → #060D1A`, grid `rgba(141,205,255,.05)` | `#F7FAFF → #E6EFFC`, grid `rgba(37,99,235,.055)` |
| Halo | `#3696FF` @ 0.58 | `#307EF6` @ 0.30 |
| Glass deep / mid / light | `#061E66` / `#155CDE` / `#5CC9FF` | same |
| Glass rim / spec | `#68DCFF` / `#E8FAFF` | `#2491F5` / `#E4F7FF` |
| Orbit head / mid / tail | `#2BB8FF` / `#7DE6FF` / `#46C8FF` | `#1A6FD8` / `#2086E8` / `#1E7CDC` |
| Orbit bead / glow | `#DDF9FF` / `#34A7FF` | `#0E4AA4` / `#2B8AFF` |
| Cage edge / glow | `#7ECDFF` / `#32A4FF` | `#2C7CE0` / `#3088FA` |
| Node core | `#E9FBFF` | `#1452AA` |
| Eye ink / sclera | `#041434`; `#ACCCEE → #FAFDFF → #D0E9FC` | same |
| Iris core / mid / deep | `#84ECFF` / `#2586FF` / `#082A7E` | same |
| Pupil / brow | `#030C1C` / `#051736` | same |
| Mouth inside / glow | `#051736` / `#65D8FF` | same |

### Lighting

- Key: upper-left/front `(-0.46, 0.68, 0.57)`. Fill: lower-right/front
  `(0.64, -0.30, 0.52)`. Half-vector specular exponent 22.
- Facet colour = 3-stop deep → mid → light ramp by diffuse + bounce + tiny
  deterministic per-facet lift, then mixed with cyan rim by
  `(1 - N·V)^2.2` and with specular white.
- Self-illumination: radial inner bloom (`#8EE7FF → #45BAFF → #1969EC`) sits
  under translucent front facets (α 0.89), so inner refraction shows through.
- Glass overlays: additive softbox at upper-left, crisp rotated elliptical
  specular (`−0.39R, −0.40R`, rotation −0.62 rad), small secondary glint, and a
  lower cyan caustic arc `0.16π → 0.84π` on the inner rim.
- Eye shading: soft unclipped socket well, curved sclera gradient, top-lid
  shadow inside the cap, iris lower-crescent refraction, glassy sheen, catchlights.

## Contrast + small-size numbers

Measured with the WCAG sRGB relative-luminance formula.

| Pair | Ratio |
| --- | --- |
| Eye ink `#041434` on sclera `#FAFDFF` | 17.80 : 1 |
| Sclera `#FAFDFF` on glass mid `#155CDE` | 5.68 : 1 |
| Dark orbit mid `#7DE6FF` on tile `#0A1628` | 12.63 : 1 |
| Dark orbit head `#2BB8FF` on tile `#0A1628` | 8.12 : 1 |
| Dark node `#E9FBFF` on tile `#0A1628` | 17.01 : 1 |
| Dark cage hairline `#7ECDFF` @ 0.48 on `#0A1628` | 3.33 : 1 |
| Light orbit head `#1A6FD8` on tile `#F7FAFF` | 4.66 : 1 |
| Light node `#1452AA` on tile `#F7FAFF` | 7.13 : 1 |
| Light bead `#0E4AA4` on tile `#F7FAFF` | 7.92 : 1 |
| Light cage hairline `#2C7CE0` @ 0.48 on `#F7FAFF` | 1.84 : 1 (decorative; vertices carry legibility) |

At 40 px: core diameter 19.1 px, eye 5.5 × 6.6 px, iris 2.9 px, outer orbit
34.7 px. At 64 px: core 30.5 px, eye 8.8 × 10.6 px, iris 4.6 px, outer orbit
55.5 px. Compact floors: node radius ≥ 1.2 px, orbit peak ≥ 1.3 px at ≤ 64 px,
eye/brow strokes ≥ 0.72–1.15 px, catchlights ≥ 0.9 px.

## Asset generation prompt (alternative raster / 3D key art)

Use this when a static hero image, social card or 3D paint-over is needed. The
shipped component is the source of truth for interactive use.

> **Prompt:** Concept 1: Glassmorphic Poly — a premium 3D app-icon mascot for a
> developer portfolio. A single self-illuminated glassmorphic icosahedral core,
> centered, roughly circular faceted silhouette with 80 crisp beveled facets.
> Translucent cool sapphire-to-cyan glass (deep facets `#061E66`, mid facets
> `#155CDE`, edge-lit facets `#5CC9FF`) with visible inner refraction, a soft
> icy-white specular highlight at upper-left, and a bright cyan fresnel rim at
> lower-right. On the front surface sit two large, expressive, integrated 3D
> Clippy-style eyes: domed glossy white sclera shaded by the sphere, vivid blue
> radial-gradient irises, deep navy pupils, two crisp white catchlights each,
> softly shaded eyelids, and two short curved dark-navy eyebrows that follow
> the curvature of the sphere and cast tiny contact shadows. A small friendly
> curved smile below. Surrounding the core is a clean, precise icosahedral node
> cage of hairline cyan-blue edges with 12 crisp glowing circular vertices and
> subtle depth fade on rear edges. Two sleek glassy orbital trajectories sweep
> around the core as thin tapered ribbons: thickest near the front-middle,
> tapering smoothly to zero at both ends with no blunt caps — one long bright
> arc crossing below the face from left to right, a second finer rear arc
> upper-left — each marked by a small luminous cyan bead near one tip. A few
> tiny sparkle motes. Dark slate-navy background (`#12263F → #060D1A`) with a
> very faint technical grid and a soft blue radial bloom. Soft studio key light
> from upper-left, cyan rim light from behind-right. Playful, curious, subtly
> witty; clean, tactile, high-end. Flat front-facing composition, centered with
> even margins, 1:1 square, 2048 px.
>
> **Negative:** no text, no letters, no badges, no speech bubbles, no
> watermark, no extra mascots, no body or limbs, no human bust features, no
> hair, no beard, no glasses, no headphones, no pasted-on flat 2D sticker eyes,
> no thick white eye outlines on top of the glass, no blunt ribbon end-caps,
> no rough torn ribbon edges, no wireframe clutter, no lens flares obscuring the
> face, no drop-shadow stickers, no low-resolution aliasing.

## Verification

```bash
npm run test -- app/components/glassmorphic-poly   # 14 unit tests
npm run typecheck && npm run lint
PORT=3212 npx playwright test                      # 24 e2e tests including /poly
```

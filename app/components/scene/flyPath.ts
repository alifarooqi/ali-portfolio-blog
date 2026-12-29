/**
 * Pure trajectory math for the flying WebGL object. Kept DOM-free so the
 * scroll choreography can be unit tested without a browser.
 *
 * Phases (driven purely by native scroll position — nothing here intercepts
 * wheel/touch/keyboard input):
 *   hero    — parked at the hero's top-right anchor, scrolling naturally.
 *   travel  — arcs from the hero anchor to the Projects stage dock as the
 *             Projects section approaches (arc + slight scale dip).
 *   project — pinned to the Projects sticky stage dock while project rows
 *             scroll past; ProjectSection/background handle accent changes.
 *   roam    — after the last row the core stays alive as a little companion:
 *             it hops between left/right perches, jumping and backflipping
 *             across the page for the rest of the home route.
 */

export interface Point {
  x: number;
  y: number;
}

export interface FlightInput {
  scrollY: number;
  viewportW: number;
  viewportH: number;
  /** Hero anchor centre in document coordinates (x is viewport-space). */
  heroAnchorDoc: Point;
  /** Projects stage dock centre in viewport coordinates (sticky-aware). */
  stageDock: Point;
  /**
   * Size multiplier used while parked in Projects (and carried through exit).
   * Defaults to 1; the object layer shrinks the core slightly on narrower
   * desktops so its halo/arcs fit the left gutter beside the cover stage.
   */
  projectScale?: number;
  projectsTopDoc: number;
  projectsBottomDoc: number;
}

export type FlightPhase = "hero" | "travel" | "project" | "roam";

export interface FlightState {
  phase: FlightPhase;
  /** Object centre in viewport CSS pixels. */
  x: number;
  y: number;
  /** 0..1 visibility handed to the canvas + background shader. */
  strength: number;
  /** Size multiplier. */
  scale: number;
  /** 0..1 eased travel progress (useful for poses/tests). */
  travel: number;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function lerp(from: number, to: number, t: number): number {
  return from + (to - from) * t;
}

export function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

/** Scroll window boundaries derived from the current layout. */
export function getFlightWindows(
  input: Pick<FlightInput, "viewportH" | "projectsTopDoc" | "projectsBottomDoc">
) {
  const { viewportH, projectsTopDoc, projectsBottomDoc } = input;
  const travelStart = viewportH * 0.04;
  // Arrive when the Projects section top is 22% down the viewport — early
  // enough that the stage is on screen and the object docks before the first
  // row reaches the reading line.
  const travelEnd = Math.max(travelStart + 1, projectsTopDoc - viewportH * 0.22);
  const roamStart = Math.max(travelEnd + 1, projectsBottomDoc - viewportH * 0.9);
  return { travelStart, travelEnd, roamStart };
}

export function computeFlight(input: FlightInput): FlightState {
  const {
    scrollY,
    viewportW,
    viewportH,
    heroAnchorDoc,
    stageDock,
    projectsTopDoc,
    projectsBottomDoc,
  } = input;
  const projectScale = clamp(input.projectScale ?? 1, 0.35, 1.25);

  const { travelStart, travelEnd, roamStart } = getFlightWindows({
    viewportH,
    projectsTopDoc,
    projectsBottomDoc,
  });

  const bulgeX = Math.min(96, viewportW * 0.045);
  const bulgeY = Math.min(90, viewportH * 0.09);

  if (scrollY <= travelStart) {
    return {
      phase: "hero",
      x: heroAnchorDoc.x,
      y: heroAnchorDoc.y - scrollY,
      strength: 1,
      scale: 1,
      travel: 0,
    };
  }

  if (scrollY < travelEnd) {
    const t = clamp((scrollY - travelStart) / (travelEnd - travelStart), 0, 1);
    const eased = easeInOutCubic(t);
    const bulge = Math.sin(Math.PI * eased);
    const stageDocY = stageDock.y + scrollY;
    const x = lerp(heroAnchorDoc.x, stageDock.x, eased) + bulge * bulgeX;
    const y = lerp(heroAnchorDoc.y, stageDocY, eased) - scrollY - bulge * bulgeY;
    return {
      phase: "travel",
      x,
      y,
      strength: 1,
      scale: lerp(1, projectScale, eased) - bulge * 0.06,
      travel: eased,
    };
  }

  if (scrollY < roamStart) {
    return {
      phase: "project",
      x: stageDock.x,
      y: stageDock.y,
      strength: 1,
      scale: projectScale,
      travel: 1,
    };
  }

  return {
    phase: "roam",
    x: stageDock.x,
    y: stageDock.y,
    strength: 1,
    scale: projectScale,
    travel: 1,
  };
}

export interface RoamInput {
  scrollY: number;
  /** Scroll position where the Projects phase hands over to the companion. */
  roamStart: number;
  viewportW: number;
  viewportH: number;
  /** Starting perch (the Projects dock, top-left) at `roamStart`. */
  dock: Point;
  /** Visual radius of the object at the roam scale (px). */
  radius: number;
  /** Minimum clearance from the viewport edges (px). */
  margin: number;
  /** Scroll distance per perch leg; defaults to 1.45× viewport height. */
  legLength?: number;
}

export interface RoamState {
  x: number;
  y: number;
  /** 0 at rest, peaks at 1 mid-jump (sin arc). */
  jump: number;
  /** 0..1 eased progress of the current leg (0 = resting at a perch). */
  progress: number;
  /** Full backflip rotation to add to the body, radians (0 on rest). */
  flip: number;
  /** Destination side: -1 left, 1 right. */
  side: -1 | 1;
  /** Current leg index; also cycles the accent wheel. */
  leg: number;
  /** Raw jump progress 0..1 within the current leg (0 during rest). */
  u: number;
  /** True when this leg wraps to the other side via an edge roll-off. */
  crossing: boolean;
}

/** Fraction of each scroll leg spent resting before the next leap starts. */
export const ROAM_REST_FRACTION = 0.32;

/**
 * Pure companion choreography after Projects. Scroll distance is split into
 * legs: each leg rests on a gutter perch, then leaps. The cycle is:
 *
 *   left-top → left-bottom    (visible backflip down the left gutter)
 *   left-bottom → right-bottom (rolls off the left edge, rolls in from the right)
 *   right-bottom → right-top  (visible backflip up the right gutter)
 *   right-top → left-top      (rolls off the right edge, rolls in from the left)
 *
 * Side switches deliberately leave the viewport before wrapping around, so
 * the companion never crosses over section copy. The flip angle is continuous
 * across leg boundaries (alternating 0 → 2π → 0 → 2π), keeping the body and
 * every orbiting ring continuous — no angular snap anywhere in the loop.
 */
export function computeRoamPose(input: RoamInput): RoamState {
  const { scrollY, roamStart, viewportW, viewportH, dock, radius, margin } = input;
  const legLength = Math.max(320, input.legLength ?? viewportH * 1.45);
  const leftX = radius + margin;
  const rightX = Math.max(leftX, viewportW - radius - margin);
  const highY = radius + margin;
  const lowY = Math.max(highY, viewportH - radius - margin);
  const offscreenLeft = -(radius + margin);
  const offscreenRight = viewportW + radius + margin;

  const perch = (slot: number): { x: number; y: number } => {
    const phase = ((slot % 4) + 4) % 4;
    const left = phase < 2;
    const low = phase === 1 || phase === 2;
    return {
      x: left ? leftX : rightX,
      y: low ? lowY : highY,
    };
  };

  const raw = Math.max(0, scrollY - roamStart) / legLength;
  const leg = Math.floor(raw);
  const legT = raw - leg;
  const u = clamp((legT - ROAM_REST_FRACTION) / (1 - ROAM_REST_FRACTION), 0, 1);
  const eased = easeInOutCubic(u);
  const from = leg === 0 ? dock : perch(leg);
  const to = perch(leg + 1);

  const arc = Math.sin(Math.PI * u);
  const crossing = Math.abs(from.y - to.y) < 0.5;
  let x: number;
  let y: number;

  if (crossing) {
    // Roll off the edge on the current side, stay hidden while wrapped, then
    // roll in from the destination edge. Velocities ease to zero on both
    // visible segments, so the only position jump happens fully offscreen.
    const exitEdge = from.x < viewportW * 0.5 ? offscreenLeft : offscreenRight;
    const enterEdge = to.x < viewportW * 0.5 ? offscreenLeft : offscreenRight;
    const EXIT_END = 0.42;
    const ENTER_START = 0.58;
    y = lerp(from.y, to.y, eased);
    if (u <= EXIT_END) {
      x = lerp(from.x, exitEdge, easeInOutCubic(u / EXIT_END));
    } else if (u < ENTER_START) {
      x = enterEdge;
    } else {
      x = lerp(enterEdge, to.x, easeInOutCubic((u - ENTER_START) / (1 - ENTER_START)));
    }
  } else {
    x = lerp(from.x, to.x, eased);
    y = lerp(from.y, to.y, eased);
  }

  const jump = u <= 0 || u >= 1 ? 0 : arc;
  // Alternate spin direction per leg while keeping the angle continuous:
  // leg 0 goes 0 → 2π, leg 1 2π → 0, leg 2 0 → 2π, … Every boundary lands
  // on the same full-turn orientation for the body AND the fractional orbit
  // rotations, so nothing snaps when a leg changes.
  const flip = Math.PI * 2 * (leg % 2 === 0 ? eased : 1 - eased);

  return {
    x,
    y,
    jump,
    progress: eased,
    flip,
    side: to.x >= viewportW * 0.5 ? 1 : -1,
    leg,
    u,
    crossing,
  };
}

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
 *   exit    — after the last row, drifts up/right and fades into the shader.
 *   gone    — off; the layer draws nothing.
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

export type FlightPhase = "hero" | "travel" | "project" | "exit" | "gone";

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
  const exitStart = Math.max(travelEnd + 1, projectsBottomDoc - viewportH * 0.9);
  const exitEnd = exitStart + Math.max(1, viewportH * 0.5);
  return { travelStart, travelEnd, exitStart, exitEnd };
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

  const { travelStart, travelEnd, exitStart, exitEnd } = getFlightWindows({
    viewportH,
    projectsTopDoc,
    projectsBottomDoc,
  });

  const bulgeX = Math.min(96, viewportW * 0.045);
  const bulgeY = Math.min(90, viewportH * 0.09);
  const exitX = Math.min(90, viewportW * 0.06);
  const exitY = Math.min(84, viewportH * 0.1);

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

  if (scrollY <= exitStart) {
    return {
      phase: "project",
      x: stageDock.x,
      y: stageDock.y,
      strength: 1,
      scale: projectScale,
      travel: 1,
    };
  }

  if (scrollY < exitEnd) {
    const t = clamp((scrollY - exitStart) / (exitEnd - exitStart), 0, 1);
    const eased = easeInOutCubic(t);
    return {
      phase: "exit",
      x: stageDock.x + eased * exitX,
      y: stageDock.y - eased * exitY,
      strength: 1 - eased,
      scale: projectScale * (1 - eased * 0.22),
      travel: 1,
    };
  }

  return {
    phase: "gone",
    x: stageDock.x + exitX,
    y: stageDock.y - exitY,
    strength: 0,
    scale: projectScale * 0.78,
    travel: 1,
  };
}

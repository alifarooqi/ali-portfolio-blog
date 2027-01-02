/**
 * Pure state machine + per-state motion targets for Glassmorphic Poly.
 *
 * UI code can drive the mascot declaratively (`state="thinking"`) or wire
 * buttons/events through `polyReducer` / `usePolyMachine`. Keeping the
 * transitions here (DOM-free) lets the reduced-motion renderer reuse the same
 * state table for its static poses.
 */

export const POLY_STATES = ["idle", "thinking", "success", "minimized"] as const;
export type PolyState = (typeof POLY_STATES)[number];
export type PolyRestoreState = Exclude<PolyState, "minimized">;

export const POLY_EVENTS = [
  "PROMPT",
  "RESOLVE",
  "SUCCEED",
  "SETTLE",
  "MINIMIZE",
  "RESTORE",
  "RESET",
] as const;
export type PolyEvent = (typeof POLY_EVENTS)[number];

export interface PolyMachineContext {
  state: PolyState;
  /** State restored when leaving `minimized`. */
  restoreTo: PolyRestoreState;
  /** Bumped whenever a state entry should replay its one-shot (e.g. success burst). */
  revision: number;
}

export function isPolyState(value: unknown): value is PolyState {
  return typeof value === "string" && (POLY_STATES as readonly string[]).includes(value);
}

export function createPolyMachine(initial: PolyState = "idle"): PolyMachineContext {
  return {
    state: initial,
    restoreTo: initial === "minimized" ? "idle" : initial,
    revision: 0,
  };
}

export function polyReducer(context: PolyMachineContext, event: PolyEvent): PolyMachineContext {
  const { state, restoreTo, revision } = context;

  switch (event) {
    case "PROMPT":
      if (state === "thinking" || state === "minimized") return context;
      return { state: "thinking", restoreTo: "thinking", revision: revision + 1 };

    case "RESOLVE":
      if (state !== "thinking") return context;
      return { state: "idle", restoreTo: "idle", revision: revision + 1 };

    case "SUCCEED":
      if (state === "minimized") return context;
      // Re-entering success replays the celebration even if already there.
      return { state: "success", restoreTo: "success", revision: revision + 1 };

    case "SETTLE":
      if (state !== "success") return context;
      return { state: "idle", restoreTo: "idle", revision: revision + 1 };

    case "MINIMIZE":
      if (state === "minimized") return context;
      return {
        state: "minimized",
        // Remember `thinking` / `success` so RESTORE resumes where it left off.
        restoreTo: state,
        revision: revision + 1,
      };

    case "RESTORE":
      if (state !== "minimized") return context;
      return { state: restoreTo, restoreTo, revision: revision + 1 };

    case "RESET":
      if (state === "idle" && restoreTo === "idle") return context;
      return { state: "idle", restoreTo: "idle", revision: revision + 1 };

    default:
      return context;
  }
}

export interface PolyMotionTargets {
  /** Multiplier for orbit + cage spin speed. */
  orbitRate: number;
  /** 0..1 amplitude of idle sway / bob. */
  float: number;
  /** 0.6..1.3 emissive intensity. */
  glow: number;
  /** Eye look target (-1..1) when not pointer-driven. */
  lookX: number;
  lookY: number;
  /** Extra brow lift in radians (left = viewer's left). */
  browLeft: number;
  browRight: number;
  /** Curious asymmetry in radians. */
  browTilt: number;
  /** 0 = open eyes, 1 = happy closed arcs. */
  happy: number;
  /** 0 = closed line smile, 1 = open smile. */
  mouthOpen: number;
  /** 0 = curved smile, 1 = small "o" (thinking). */
  mouthO: number;
  /** Eye scale multiplier. */
  eyeWide: number;
  /** Node / pulse energy multiplier. */
  pulse: number;
  /** 0 = full size, 1 = compact badge. */
  minimized: number;
}

export const POLY_MOTION_TARGETS: Record<PolyState, PolyMotionTargets> = {
  idle: {
    orbitRate: 1,
    float: 1,
    glow: 0.9,
    lookX: 0,
    lookY: 0,
    browLeft: 0,
    browRight: 0,
    browTilt: 0,
    happy: 0,
    mouthOpen: 0,
    mouthO: 0,
    eyeWide: 1,
    pulse: 1,
    minimized: 0,
  },
  thinking: {
    orbitRate: 2.1,
    float: 0.4,
    glow: 1.05,
    lookX: 0.62,
    lookY: 0.56,
    browLeft: 0.105,
    browRight: -0.02,
    browTilt: 0.11,
    happy: 0,
    mouthOpen: 0,
    mouthO: 1,
    eyeWide: 1.02,
    pulse: 1.75,
    minimized: 0,
  },
  success: {
    orbitRate: 2.8,
    float: 0.2,
    glow: 1.22,
    lookX: 0,
    lookY: 0,
    browLeft: 0.06,
    browRight: 0.045,
    browTilt: 0,
    happy: 1,
    mouthOpen: 1,
    mouthO: 0,
    eyeWide: 1,
    pulse: 2.2,
    minimized: 0,
  },
  minimized: {
    orbitRate: 0.45,
    float: 0.25,
    glow: 0.78,
    lookX: 0,
    lookY: -0.08,
    browLeft: -0.012,
    browRight: -0.012,
    browTilt: 0,
    happy: 0,
    mouthOpen: 0,
    mouthO: 0,
    eyeWide: 0.96,
    pulse: 0.65,
    minimized: 1,
  },
};

/** Deterministic pose used when `prefers-reduced-motion: reduce` is active. */
export function staticPoseForState(state: PolyState): {
  orbitAngle: number;
  targets: PolyMotionTargets;
} {
  const orbitByState: Record<PolyState, number> = {
    idle: 0.5,
    thinking: 1.05,
    success: 2.35,
    minimized: 0.2,
  };
  return { orbitAngle: orbitByState[state], targets: POLY_MOTION_TARGETS[state] };
}

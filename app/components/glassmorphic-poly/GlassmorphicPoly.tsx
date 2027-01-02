"use client";

import {
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import {
  POLY_MOTION_TARGETS,
  createPolyMachine,
  polyReducer,
  staticPoseForState,
  type PolyState,
} from "./polyMachine";
import { drawPoly, type PolyPose } from "./renderPoly";
import { clamp } from "./polyGeometry";
import "./GlassmorphicPoly.scss";

const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

function subscribeReducedMotion(callback: () => void) {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

function getReducedMotion() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches;
}

// SSR renders the static pose; the live canvas takes over after hydration
// when motion is allowed.
function getReducedMotionServerSnapshot() {
  return true;
}

/** True when the visitor asked the OS to reduce motion. */
export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeReducedMotion,
    getReducedMotion,
    getReducedMotionServerSnapshot
  );
}

/**
 * Optional companion hook for wiring buttons/events through the Poly state
 * machine. The component itself is fully controllable via `state`.
 */
export function usePolyMachine(initial: PolyState = "idle") {
  const [context, send] = useReducer(polyReducer, initial, createPolyMachine);
  return { ...context, send };
}

export interface GlassmorphicPolyProps {
  /** Square CSS size: a number (px) or any CSS length (`"100%"`, `"4rem"`). */
  size?: number | string;
  /** Controlled animation state. Omit to use `defaultState` + `autoSettleMs`. */
  state?: PolyState;
  /** Initial state for uncontrolled usage. Defaults to `"idle"`. */
  defaultState?: PolyState;
  /** Uncontrolled only: auto-settle from `success` back to `idle` after this many ms. */
  autoSettleMs?: number;
  /** Slate/navy artwork theme. Use `"light"` on paper-coloured surfaces. */
  theme?: "dark" | "light";
  /** Draw the rounded slate tile + grid behind the mascot (recommended under 72px). */
  backdrop?: boolean;
  /** Let Poly's eyes and tilt follow the pointer while idle. */
  interactive?: boolean;
  /** Freeze on the canonical static pose for the current state (no RAF). */
  paused?: boolean;
  /** Accessible name; pass `null` when the mascot is purely decorative. */
  label?: string | null;
  className?: string;
  style?: CSSProperties;
  /** Notified whenever the effective state changes (including machine-driven settles). */
  onStateChange?: (state: PolyState) => void;
}

function makeStaticPose(state: PolyState): PolyPose {
  const { orbitAngle, targets } = staticPoseForState(state);
  return {
    clock: 0.8,
    orbitAngle,
    orbitSpeed: targets.orbitRate,
    float: targets.float,
    glow: targets.glow,
    pointerX: 0,
    pointerY: 0,
    lookX: targets.lookX,
    lookY: targets.lookY,
    blink: 0,
    happy: targets.happy,
    browLeft: targets.browLeft,
    browRight: targets.browRight,
    browTilt: targets.browTilt,
    mouthOpen: targets.mouthOpen,
    mouthO: targets.mouthO,
    eyeWide: targets.eyeWide,
    pulse: targets.pulse,
    minimized: targets.minimized,
    celebrateAge: -1,
  };
}

function sizeToCss(size: number | string): string {
  return typeof size === "number" ? `${size}px` : size;
}

export function GlassmorphicPoly({
  size = 64,
  state,
  defaultState = "idle",
  autoSettleMs = 0,
  theme = "dark",
  backdrop = false,
  interactive = true,
  paused = false,
  label = "Poly, the glassmorphic portfolio assistant",
  className,
  style,
  onStateChange,
}: GlassmorphicPolyProps) {
  const [machine, dispatch] = useReducer(polyReducer, defaultState, createPolyMachine);
  const currentState = state ?? machine.state;

  const reducedMotion = usePrefersReducedMotion();
  const animated = !reducedMotion && !paused;

  const rootRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cssSize, setCssSize] = useState(0);

  const handleChangeRef = useRef(onStateChange);
  const liveRef = useRef({ currentState, theme, backdrop, interactive, animated });

  const pointerTargetRef = useRef({ x: 0, y: 0 });
  const poseRef = useRef<PolyPose | null>(null);
  const elapsedRef = useRef(0);
  const celebrateStartRef = useRef(-1);
  const celebratePendingRef = useRef(false);
  const prevStateRef = useRef<PolyState | null>(null);

  useEffect(() => {
    handleChangeRef.current = onStateChange;
    liveRef.current = { currentState, theme, backdrop, interactive, animated };
  }, [currentState, theme, backdrop, interactive, animated, onStateChange]);

  // State-entry side effects: replay the success burst, notify listeners.
  useEffect(() => {
    const previous = prevStateRef.current;
    if (previous === currentState) return;
    prevStateRef.current = currentState;
    if (previous !== null) handleChangeRef.current?.(currentState);
    if (currentState === "success" && previous !== "success") {
      celebrateStartRef.current = -1;
      celebratePendingRef.current = true;
    }
    if (currentState !== "success") {
      celebrateStartRef.current = -1;
      celebratePendingRef.current = false;
    }
  }, [currentState]);

  // Uncontrolled convenience: settle success back to idle after a beat.
  useEffect(() => {
    if (state !== undefined || !autoSettleMs || currentState !== "success") return;
    const timer = window.setTimeout(() => dispatch("SETTLE"), autoSettleMs);
    return () => window.clearTimeout(timer);
  }, [state, autoSettleMs, currentState]);

  // Track the rendered square size without assuming a fixed pixel size.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const measure = () => {
      const rect = root.getBoundingClientRect();
      const next = Math.max(16, Math.min(rect.width, rect.height));
      setCssSize((previous) => (Math.abs(previous - next) > 0.1 ? next : previous));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  // Draw one canonical static frame (reduced motion, paused, SSR-first paint).
  useEffect(() => {
    if (animated || cssSize <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const backing = Math.max(1, Math.round(cssSize * dpr));
    if (canvas.width !== backing || canvas.height !== backing) {
      canvas.width = backing;
      canvas.height = backing;
    }
    drawPoly({
      ctx,
      cssSize,
      dpr,
      theme,
      backdrop,
      state: currentState,
      pose: makeStaticPose(currentState),
    });
  }, [animated, cssSize, currentState, theme, backdrop]);

  // Live animation loop + pointer tracking.
  useEffect(() => {
    if (!animated || cssSize <= 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let lastTime = performance.now();
    let disposed = false;
    let blinkCountdown = 2.2 + Math.random() * 2.2;
    let blinkTime = 0;
    let blinking = false;

    if (!poseRef.current) {
      poseRef.current = makeStaticPose(prevStateRef.current ?? liveRef.current.currentState);
    }
    const pose = poseRef.current;

    const onPointerMove = (event: PointerEvent) => {
      if (!liveRef.current.interactive) return;
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const halfW = rect.width / 2;
      const halfH = rect.height / 2;
      pointerTargetRef.current.x = clamp((event.clientX - (rect.left + halfW)) / halfW / 1.35, -1, 1);
      pointerTargetRef.current.y = clamp(-(event.clientY - (rect.top + halfH)) / halfH / 1.35, -1, 1);
    };
    const resetPointer = () => {
      pointerTargetRef.current.x = 0;
      pointerTargetRef.current.y = 0;
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("blur", resetPointer);
    document.documentElement.addEventListener("pointerleave", resetPointer);

    const tick = (now: number) => {
      if (disposed) return;
      raf = requestAnimationFrame(tick);

      const dt = clamp((now - lastTime) / 1000, 0, 0.05);
      lastTime = now;
      elapsedRef.current += dt;
      const elapsed = elapsedRef.current;

      const live = liveRef.current;
      const state = live.currentState;
      const targets = POLY_MOTION_TARGETS[state];
      const ease = 1 - Math.exp(-dt * 6.5);
      const slowEase = 1 - Math.exp(-dt * 5);

      pose.clock = elapsed;

      // Success burst clock.
      let celebrateAge = -1;
      if (state === "success") {
        if (celebratePendingRef.current || celebrateStartRef.current < 0) {
          celebratePendingRef.current = false;
          celebrateStartRef.current = elapsed;
        }
        celebrateAge = elapsed - celebrateStartRef.current;
        if (celebrateAge > 1.4) celebrateAge = -1;
      } else {
        celebrateStartRef.current = -1;
        celebratePendingRef.current = false;
      }
      pose.celebrateAge = celebrateAge;

      // Orbit speed: a brief burst during success, then a lively hum.
      const burst = state === "success" && celebrateAge >= 0 ? 1 + 0.55 * Math.exp(-celebrateAge * 3.2) : 1;
      const rateTarget = targets.orbitRate * burst;
      pose.orbitSpeed += (rateTarget - pose.orbitSpeed) * slowEase;
      pose.orbitAngle += dt * 0.62 * pose.orbitSpeed * (state === "minimized" ? 0.72 : 1);

      pose.float += (targets.float - pose.float) * slowEase;
      pose.glow += (targets.glow - pose.glow) * slowEase;
      pose.pulse += (targets.pulse - pose.pulse) * slowEase;
      pose.minimized += (targets.minimized - pose.minimized) * (1 - Math.exp(-dt * 4.4));

      pose.happy += (targets.happy - pose.happy) * (1 - Math.exp(-dt * 8.5));
      pose.mouthOpen += (targets.mouthOpen - pose.mouthOpen) * (1 - Math.exp(-dt * 7.5));
      pose.mouthO += (targets.mouthO - pose.mouthO) * (1 - Math.exp(-dt * 9));
      pose.browLeft += (targets.browLeft - pose.browLeft) * ease;
      pose.browRight += (targets.browRight - pose.browRight) * ease;
      pose.browTilt += (targets.browTilt - pose.browTilt) * ease;
      pose.eyeWide += (targets.eyeWide - pose.eyeWide) * ease;

      // Pointer parallax always eases toward the cursor target.
      const ptrTargetX = live.interactive ? pointerTargetRef.current.x : 0;
      const ptrTargetY = live.interactive ? pointerTargetRef.current.y : 0;
      pose.pointerX += (ptrTargetX - pose.pointerX) * (1 - Math.exp(-dt * 4.5));
      pose.pointerY += (ptrTargetY - pose.pointerY) * (1 - Math.exp(-dt * 4.5));

      // Gaze: pointer-follow + tiny wander at idle; deliberate targets otherwise.
      let lookTargetX = targets.lookX;
      let lookTargetY = targets.lookY;
      if (state === "idle") {
        lookTargetX = clamp(ptrTargetX * 0.84 + Math.sin(elapsed * 0.52) * 0.16, -0.94, 0.94);
        lookTargetY = clamp(ptrTargetY * 0.72 + Math.sin(elapsed * 0.41 + 1.1) * 0.12, -0.82, 0.82);
      } else if (state === "thinking") {
        // Small darting micro-saccades keep the "thinking" pose alive.
        lookTargetX = clamp(targets.lookX + Math.sin(elapsed * 2.3) * 0.07, -1, 1);
        lookTargetY = clamp(targets.lookY + Math.sin(elapsed * 1.7 + 0.8) * 0.06, -1, 1);
      }
      pose.lookX += (lookTargetX - pose.lookX) * (1 - Math.exp(-dt * 9));
      pose.lookY += (lookTargetY - pose.lookY) * (1 - Math.exp(-dt * 9));

      // Blink scheduling (paused while minimized).
      let blinkAmount = 0;
      if (state === "minimized") {
        blinking = false;
        blinkCountdown = Math.max(blinkCountdown, 1.4);
      } else if (!blinking) {
        blinkCountdown -= dt;
        if (blinkCountdown <= 0) {
          blinking = true;
          blinkTime = 0;
        }
      }
      if (blinking) {
        blinkTime += dt;
        const phase = blinkTime / 0.15;
        if (phase >= 1) {
          blinking = false;
          blinkCountdown = 2.3 + Math.random() * 3.3;
          blinkAmount = 0;
        } else {
          blinkAmount = Math.sin(Math.PI * phase);
        }
      }
      pose.blink = blinkAmount;

      // Keep the backing store in step with DPR changes (browser zoom, monitor swap).
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const backing = Math.max(1, Math.round(cssSize * dpr));
      if (canvas.width !== backing || canvas.height !== backing) {
        canvas.width = backing;
        canvas.height = backing;
      }

      drawPoly({
        ctx,
        cssSize,
        dpr,
        theme: live.theme,
        backdrop: live.backdrop,
        state,
        pose,
      });
    };

    raf = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("blur", resetPointer);
      document.documentElement.removeEventListener("pointerleave", resetPointer);
    };
  }, [animated, cssSize]);

  const classes = [
    "gpoly",
    backdrop ? "gpoly--backdrop" : "",
    theme === "light" ? "gpoly--light" : "gpoly--dark",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");

  const styleVars = {
    ...style,
    "--gpoly-size": sizeToCss(size),
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      className={classes}
      style={styleVars}
      role={label ? "img" : undefined}
      aria-label={label ?? undefined}
      aria-hidden={label ? undefined : true}
      data-state={currentState}
      data-theme={theme}
      data-backdrop={backdrop ? "true" : "false"}
      data-motion={animated ? "animated" : "reduced"}
      data-minimized={currentState === "minimized" ? "true" : "false"}
    >
      <canvas ref={canvasRef} className="gpoly__canvas" aria-hidden="true" />
    </div>
  );
}

export default GlassmorphicPoly;

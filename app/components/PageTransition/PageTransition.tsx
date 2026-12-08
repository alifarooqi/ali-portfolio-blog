"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { isInternalNavLink, normalizePath } from "@/lib/pageTransition";
import { signatureStrokeWidth } from "@/lib/signature";
import { usePrefersReducedMotion } from "@/app/components/animaiton/usePrefersReducedMotion";
import CommonConfig from "@/app/config/CommonConfig";
import "./PageTransition.scss";

// How long the panel takes to slide up over the page.
const COVER_MS = 280;
// Minimum time the page stays fully covered once the panel has landed. This is
// what makes a prefetched (near-instant) navigation read as a deliberate
// transition instead of a flicker.
const MIN_HOLD_MS = 220;
// How long the panel takes to lift away and reveal the destination.
const LIFT_MS = 320;
// Belt-and-braces: if navigation never lands (offline, aborted, same-route),
// the cover must not strand itself over the page.
const SAFETY_MS = 3000;

type Phase = "idle" | "covering" | "holding" | "lifting";

/**
 * Two-letter mark shown on the cover. Derived from the configured name so the
 * transition needs no logo asset and stays correct for forks of the template.
 */
function deriveMonogram(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0].charAt(0)}${words[words.length - 1].charAt(0)}`.toUpperCase();
}

const MONOGRAM = deriveMonogram(CommonConfig.name);

// The signature is this template's only brand mark, so it doubles as the cover
// logo: a configured signature path is drawn tinted to the brand colour, and
// the monogram stands in when it isn't set. Both are resolved once at module
// scope — they come from static config and never change at runtime.
const SIGNATURE = CommonConfig.signature;
const SIGNATURE_STROKE_WIDTH = signatureStrokeWidth(SIGNATURE.viewBox);

/**
 * Full-bleed panel that covers the viewport while an internal navigation is
 * in flight, then lifts away.
 *
 * Why an overlay rather than React's `<ViewTransition>`: the panel hides the
 * route swap entirely, so no exit animation is needed and the App Router's
 * server-rendered content is never held mounted. That also keeps this free of
 * a React 19.3 dependency and free of the `::view-transition` snapshot
 * problems a page-wide capture would have with the WebGL shader background.
 *
 * Reduced motion unmounts the whole machine rather than just hiding it, so
 * there is no way for a timed transition to be left mid-flight.
 */
export default function PageTransition() {
  const reducedMotion = usePrefersReducedMotion();
  if (reducedMotion) return null;
  return <TransitionLayer />;
}

/**
 * The timing state machine. Mounted only when motion is allowed.
 *
 * Renders on the server in its `idle` state, so it never covers the first
 * paint (a covering splash would hurt LCP and CLS for no benefit).
 */
function TransitionLayer() {
  const pathname = usePathname();
  const [phase, setPhase] = useState<Phase>("idle");

  // Destination pathname we are covering for, or null when idle.
  const pendingRef = useRef<string | null>(null);
  const coveredAtRef = useRef(0);
  // Monotonic id for the in-flight transition. Every scheduled callback
  // checks it, so a stale timer from an interrupted transition can never
  // move the overlay.
  const tokenRef = useRef(0);
  const timersRef = useRef<number[]>([]);

  const clearTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  }, []);

  const schedule = useCallback((ms: number, fn: () => void, token: number) => {
    const id = window.setTimeout(() => {
      if (tokenRef.current !== token) return;
      fn();
    }, ms);
    timersRef.current.push(id);
  }, []);

  const finish = useCallback(
    (token: number) => {
      if (tokenRef.current !== token) return;
      clearTimers();
      pendingRef.current = null;
      setPhase("idle");
    },
    [clearTimers]
  );

  const lift = useCallback(
    (token: number) => {
      if (tokenRef.current !== token) return;
      clearTimers();
      setPhase("lifting");
      schedule(LIFT_MS, () => finish(token), token);
    },
    [clearTimers, finish, schedule]
  );

  // Detect navigation intent and start covering.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      // A transition is already in flight; let it finish rather than
      // restarting mid-cover.
      if (pendingRef.current !== null) return;

      const target = event.target;
      if (!(target instanceof Element)) return;

      const anchor = target.closest("a");
      if (!anchor) return;

      const href = anchor.getAttribute("href");
      const eligible = isInternalNavLink({
        href,
        currentPath: window.location.pathname,
        origin: window.location.origin,
        target: anchor.getAttribute("target"),
        download: anchor.hasAttribute("download"),
        button: event.button,
        modifier: event.metaKey || event.ctrlKey || event.shiftKey || event.altKey,
      });
      if (!eligible || !href) return;

      let destination: string;
      try {
        destination = normalizePath(new URL(href, window.location.origin).pathname);
      } catch {
        return;
      }

      const token = ++tokenRef.current;
      clearTimers();
      pendingRef.current = destination;
      coveredAtRef.current = Date.now();
      setPhase("covering");

      schedule(COVER_MS, () => setPhase("holding"), token);
      schedule(SAFETY_MS, () => finish(token), token);
    };

    // Capture phase: the cover must start before Next's Link handler commits
    // the navigation, or the destination can paint before we react.
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [clearTimers, schedule, finish]);

  // Lift once the destination has actually rendered.
  useEffect(() => {
    const pending = pendingRef.current;
    if (pending === null) return;
    if (normalizePath(pathname) !== pending) return;

    const token = tokenRef.current;
    // Measure from the click so the total cover time stays constant even when
    // the route resolves immediately.
    const elapsed = Date.now() - coveredAtRef.current;
    const remaining = Math.max(0, COVER_MS + MIN_HOLD_MS - elapsed);
    schedule(remaining, () => lift(token), token);
  }, [pathname, lift, schedule]);

  // Drop pending timers if the component is torn down mid-transition.
  useEffect(() => clearTimers, [clearTimers]);

  return (
    <div
      className={`page-transition page-transition--${phase}`}
      aria-hidden="true"
      data-testid="page-transition"
    >
      {SIGNATURE.signaturePathD ? (
        // Stroke + currentColor rather than a mapping/filter: the path is the
        // same mark the hero draws, and `color` on the wrapper is the brand
        // token, so the tint stays theme-aware for free.
        <svg
          className="page-transition__logo"
          viewBox={SIGNATURE.viewBox}
          fill="none"
        >
          <path
            d={SIGNATURE.signaturePathD}
            stroke="currentColor"
            strokeWidth={SIGNATURE_STROKE_WIDTH}
          />
        </svg>
      ) : (
        <span className="page-transition__mark">{MONOGRAM}</span>
      )}
      <span className="page-transition__rule" />
    </div>
  );
}

"use client";

import { useSyncExternalStore } from "react";

/**
 * Live-reactive `prefers-reduced-motion: reduce` check.
 *
 * `useCursorMotionGate` combines this with a fine-pointer check, which is
 * wrong for anything that should still run on touch devices. The page
 * transition and its cover overlay are viewport-wide, so they run everywhere
 * — but must disappear entirely for motion-sensitive visitors, not merely
 * animate faster.
 *
 * Subscribes via useSyncExternalStore so an OS-level toggle mid-session is
 * picked up without a remount. Returns false during SSR, so the server render
 * matches the "motion allowed" path.
 */
const QUERY = "(prefers-reduced-motion: reduce)";

function subscribe(callback: () => void) {
  const mql = window.matchMedia(QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getSnapshot() {
  return window.matchMedia(QUERY).matches;
}

function getServerSnapshot() {
  return false;
}

export function usePrefersReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

"use client";

import { useEffect } from "react";
import { ACCENT_MAX_CYCLE } from "../components/scene/scenePalette";
import { setAmbientAccentSlot } from "../components/scene/sceneState";

// Slow enough to stay peripheral while reading; the shader eases between
// slots (~1.5s), so the background breathes rather than jumps.
const ACCENT_STEP_MS = 9000;

function normalizeSlot(slot: number): number {
  if (!Number.isFinite(slot)) return 0;
  return ((Math.trunc(slot) % ACCENT_MAX_CYCLE) + ACCENT_MAX_CYCLE) % ACCENT_MAX_CYCLE;
}

interface BlogNebulaAccentProps {
  /** Wheel slot shown on load (the post's persistent hue). */
  initialSlot: number;
}

/**
 * Drives the full-bleed ShaderBackground accent on a blog post page: starts
 * on the post's deterministic hue and slowly cycles the 12-slot wheel.
 *
 * The /blog index uses BlogList instead, which publishes the active row's
 * slot so the nebula hue follows the scroll like the Projects section.
 * Respects prefers-reduced-motion by holding one static hue.
 */
export default function BlogNebulaAccent({ initialSlot }: BlogNebulaAccentProps) {
  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const baseSlot = normalizeSlot(initialSlot);
    let step = 0;

    const apply = () => {
      setAmbientAccentSlot((baseSlot + step) % ACCENT_MAX_CYCLE);
    };
    apply();

    let timer: number | null = null;
    if (!reduceMotion.matches) {
      timer = window.setInterval(() => {
        step = (step + 1) % ACCENT_MAX_CYCLE;
        apply();
      }, ACCENT_STEP_MS);
    }

    return () => {
      if (timer !== null) window.clearInterval(timer);
      setAmbientAccentSlot(null);
    };
  }, [initialSlot]);

  return null;
}

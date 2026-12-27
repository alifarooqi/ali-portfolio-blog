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

function cardSlot(target: EventTarget | null): number | null {
  if (!(target instanceof Element)) return null;
  const card = target.closest<HTMLElement>("[data-accent-slot]");
  if (!card) return null;
  const raw = Number(card.dataset.accentSlot);
  return Number.isFinite(raw) ? normalizeSlot(raw) : null;
}

interface BlogNebulaAccentProps {
  /** Wheel slot shown on load (post's persistent hue on detail pages). */
  initialSlot: number;
  /**
   * On the /blog index, hovering or keyboard-focusing a card previews that
   * post's hue; leaving returns to the slow ambient cycle.
   */
  interactive?: boolean;
}

/**
 * Drives the full-bleed ShaderBackground accent on blog routes.
 *
 * Deliberately never renders a second floating orb: the nebula is already
 * full-viewport, so tinting it in place keeps the reading surface free of a
 * competing focal point. Respects prefers-reduced-motion by holding a single
 * static hue with no timer or hover previews.
 */
export default function BlogNebulaAccent({
  initialSlot,
  interactive = false,
}: BlogNebulaAccentProps) {
  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const baseSlot = normalizeSlot(initialSlot);
    let cycleSlot = baseSlot;
    let step = 0;
    let hoverSlot: number | null = null;
    let focusSlot: number | null = null;

    const apply = () => {
      setAmbientAccentSlot(hoverSlot ?? focusSlot ?? cycleSlot);
    };
    apply();

    let timer: number | null = null;
    if (!reduceMotion.matches) {
      timer = window.setInterval(() => {
        step = (step + 1) % ACCENT_MAX_CYCLE;
        cycleSlot = (baseSlot + step) % ACCENT_MAX_CYCLE;
        apply();
      }, ACCENT_STEP_MS);
    }

    const listeners: Array<[string, EventListener]> = [];
    if (interactive && !reduceMotion.matches) {
      let hoveredCard: Element | null = null;
      let focusedCard: Element | null = null;

      const onPointerOver: EventListener = (event) => {
        const pointer = event as PointerEvent;
        if (pointer.pointerType === "touch") return;
        const slot = cardSlot(pointer.target);
        if (slot === null) return;
        hoveredCard = (pointer.target as Element).closest("[data-accent-slot]");
        hoverSlot = slot;
        apply();
      };
      const onPointerOut: EventListener = (event) => {
        const pointer = event as PointerEvent;
        if (pointer.pointerType === "touch" || !hoveredCard) return;
        const next = pointer.relatedTarget;
        if (next instanceof Node && hoveredCard.contains(next)) return;
        hoveredCard = null;
        hoverSlot = null;
        apply();
      };
      const onFocusIn: EventListener = (event) => {
        const slot = cardSlot(event.target);
        if (slot === null) return;
        focusedCard = (event.target as Element).closest("[data-accent-slot]");
        focusSlot = slot;
        apply();
      };
      const onFocusOut: EventListener = (event) => {
        if (!focusedCard) return;
        const next = (event as FocusEvent).relatedTarget;
        if (next instanceof Node && focusedCard.contains(next)) return;
        focusedCard = null;
        focusSlot = null;
        apply();
      };

      listeners.push(
        ["pointerover", onPointerOver],
        ["pointerout", onPointerOut],
        ["focusin", onFocusIn],
        ["focusout", onFocusOut]
      );
      listeners.forEach(([type, listener]) => document.addEventListener(type, listener));
    }

    return () => {
      if (timer !== null) window.clearInterval(timer);
      listeners.forEach(([type, listener]) => document.removeEventListener(type, listener));
      setAmbientAccentSlot(null);
    };
  }, [initialSlot, interactive]);

  return null;
}

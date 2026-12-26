import { getLenisInstance } from "./lenis";

/**
 * Smooth-scroll so the element is centered vertically in the viewport (or
 * top-aligned if it is taller than the viewport). Used by home-page section
 * navigation and the Projects stage chapter controls.
 *
 * Routes through Lenis when it's active (desktop pointers, no reduced-motion)
 * because Lenis hijacks native scroll there and window.scrollTo({ behavior:
 * "smooth" }) is unreliable. Falls back to native scroll on touch /
 * reduced-motion, where Lenis is off, and uses instant scrolling when the
 * user asked for reduced motion.
 */
export function scrollToElementCentered(element: HTMLElement | null | undefined): void {
  if (!element) return;

  const rect = element.getBoundingClientRect();
  const offset = window.innerHeight > rect.height ? (window.innerHeight - rect.height) / 2 : 0;
  const target = rect.top + window.scrollY - offset;

  const lenis = getLenisInstance();
  if (lenis) {
    lenis.scrollTo(target);
    return;
  }

  const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  window.scrollTo({
    top: target,
    left: 0,
    behavior: prefersReducedMotion ? "auto" : "smooth",
  });
}

/**
 * Smooth-scroll to the element with the given id, centered vertically where
 * possible. Public entry point used by SectionNav/hero CTAs.
 */
export function scrollToSection(sectionId: string): void {
  scrollToElementCentered(document.getElementById(sectionId));
}

import { ACCENT_MAX_CYCLE } from "../components/scene/scenePalette";

/**
 * Stable 0..ACCENT_MAX_CYCLE-1 hue slot for a post slug.
 *
 * FNV-1a keeps a post's nebula hue consistent between the /blog index card
 * (hover/focus preview) and its /blog/[slug] detail page, without storing any
 * per-post accent in the content snapshot.
 */
export function postAccentSlot(slug: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < slug.length; i++) {
    hash ^= slug.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % ACCENT_MAX_CYCLE;
}

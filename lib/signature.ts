/**
 * Geometry helpers for the signature mark.
 *
 * The signature is treated as a **single stroked path**, not a filled glyph:
 * the hero draws it on, the page-transition cover shows it, and the OG card
 * paints it. All three derive their stroke width from here so they cannot
 * drift, and all three size it from the viewBox aspect ratio so a signature
 * exported at any proportions still sits correctly.
 */

function parseViewBox(viewBox: string): number[] {
  return viewBox
    // viewBox accepts commas or whitespace as separators, and some exporters
    // emit both ("0, 0, 434, 365").
    .split(/[\s,]+/)
    .map((value) => Number.parseFloat(value))
    .filter((value) => Number.isFinite(value));
}

/**
 * Stroke width for the signature path, derived from its viewBox.
 *
 * The signature is drawn at very different rendered sizes — a few rem in the
 * hero, a different height on the cover and in the OG card — so the stroke
 * can't be a fixed number: a 1-unit stroke on a 400-unit-wide viewBox all but
 * disappears, and a hardcoded value would look wrong for any other export.
 * Scaling to 1/100th of the longest viewBox axis keeps the line weight
 * optically consistent regardless of how the signature was drawn or how large
 * it is rendered.
 */
export function signatureStrokeWidth(viewBox: string): number {
  const coords = parseViewBox(viewBox);

  // A missing or unparseable viewBox shouldn't blow up the stroke attribute.
  if (coords.length === 0) return 1;

  return Math.max(...coords) / 100;
}

/**
 * Width ÷ height of the signature's viewBox, for callers that set one
 * dimension explicitly and need the other to follow.
 *
 * Falls back to 1 (square) when the box is missing, malformed, or has a zero
 * extent — a wrong aspect ratio is cosmetic, an Infinity in a style prop is
 * not.
 */
export function signatureAspectRatio(viewBox: string): number {
  const coords = parseViewBox(viewBox);
  if (coords.length < 4) return 1;

  const width = coords[2];
  const height = coords[3];
  if (!(width > 0) || !(height > 0)) return 1;

  return width / height;
}

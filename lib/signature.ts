/**
 * Stroke width for the signature SVG path, derived from its viewBox.
 *
 * The signature is drawn at very different rendered sizes — a few rem in the
 * hero, a different height on the page-transition cover — so the stroke can't
 * be a fixed number: a 1-unit stroke on a 400-unit-wide viewBox all but
 * disappears, and a hardcoded value would look wrong for any other export.
 * Scaling to 1/100th of the longest viewBox axis keeps the line weight
 * optically consistent regardless of how the signature was drawn or how large
 * it is rendered.
 *
 * Shared by `TopSection` (hero) and `PageTransition` (cover) so the two can
 * never drift apart.
 */
export function signatureStrokeWidth(viewBox: string): number {
  const coords = viewBox
    // viewBox accepts commas or whitespace as separators, and some exporters
    // emit both ("0, 0, 434, 365").
    .split(/[\s,]+/)
    .map((value) => Number.parseFloat(value))
    .filter((value) => Number.isFinite(value));

  // A missing or unparseable viewBox shouldn't blow up the stroke attribute.
  if (coords.length === 0) return 1;

  return Math.max(...coords) / 100;
}

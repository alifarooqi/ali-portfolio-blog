import { describe, expect, it } from "vitest";
import { ACCENT_MAX_CYCLE } from "../components/scene/scenePalette";
import { postAccentSlot } from "./blogAccent";

describe("postAccentSlot", () => {
  it("returns a stable slot within the accent wheel for the same slug", () => {
    const slug = "ai-transformation-for-small-businesses-be-the-tortoise-not-the-hare-f95b2c1b69fe";
    const first = postAccentSlot(slug);
    expect(Number.isInteger(first)).toBe(true);
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(ACCENT_MAX_CYCLE);
    expect(postAccentSlot(slug)).toBe(first);
  });

  it("handles empty and unicode slugs without throwing", () => {
    for (const slug of ["", "a", "从-github-issue-to-pull-request", "x".repeat(400)]) {
      const slot = postAccentSlot(slug);
      expect(slot).toBeGreaterThanOrEqual(0);
      expect(slot).toBeLessThan(ACCENT_MAX_CYCLE);
    }
  });

  it("spreads a realistic set of slugs across multiple wheel slots", () => {
    const slugs = [
      "ai-transformation-for-small-businesses-1",
      "a-new-digital-divide-2",
      "laya-vs-jev-3",
      "from-github-issue-to-pull-request-4",
      "agentic-browsing-is-the-new-seo-5",
      "china-digital-strategy-6",
    ];
    const slots = new Set(slugs.map(postAccentSlot));
    expect(slots.size).toBeGreaterThan(1);
  });
});

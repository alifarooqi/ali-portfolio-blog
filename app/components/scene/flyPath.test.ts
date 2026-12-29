import { describe, expect, it } from "vitest";
import {
  ROAM_REST_FRACTION,
  computeFlight,
  computeRoamPose,
  easeInOutCubic,
  getFlightWindows,
  type FlightInput,
} from "./flyPath";
import { ACCENT_MAX_CYCLE, accentHex, hexToRgb, normalizeAccentSlot } from "./scenePalette";

const baseInput: FlightInput = {
  scrollY: 0,
  viewportW: 1440,
  viewportH: 900,
  heroAnchorDoc: { x: 1180, y: 140 },
  stageDock: { x: 220, y: 140 },
  projectsTopDoc: 1000,
  projectsBottomDoc: 3000,
};

describe("flyPath windows", () => {
  it("derives travel/exit windows from layout and viewport height", () => {
    expect(getFlightWindows(baseInput)).toEqual({
      travelStart: 36,
      travelEnd: 802,
      roamStart: 2190,
    });
  });

  it("keeps windows ordered even for a very short page", () => {
    const w = getFlightWindows({
      viewportH: 900,
      projectsTopDoc: 100,
      projectsBottomDoc: 150,
    });
    expect(w.travelEnd).toBeGreaterThan(w.travelStart);
    expect(w.roamStart).toBeGreaterThan(w.travelEnd);
  });
});

describe("computeFlight", () => {
  it("parks at the hero anchor at the top of the page", () => {
    const f = computeFlight(baseInput);
    expect(f.phase).toBe("hero");
    expect(f.x).toBe(1180);
    expect(f.y).toBe(140);
    expect(f.strength).toBe(1);
    expect(f.scale).toBe(1);
  });

  it("scrolls the hero anchor naturally with the page", () => {
    const f = computeFlight({ ...baseInput, scrollY: 30 });
    expect(f.phase).toBe("hero");
    expect(f.y).toBe(110);
  });

  it("travels between hero and stage and lands exactly on the dock", () => {
    const mid = computeFlight({ ...baseInput, scrollY: 400 });
    expect(mid.phase).toBe("travel");
    expect(mid.x).toBeGreaterThan(220);
    expect(mid.x).toBeLessThan(1180);
    expect(mid.travel).toBeGreaterThan(0);
    expect(mid.travel).toBeLessThan(1);
    expect(mid.strength).toBe(1);

    const landed = computeFlight({ ...baseInput, scrollY: 802 });
    expect(landed.phase).toBe("project");
    expect(landed.x).toBeCloseTo(220, 6);
    expect(landed.y).toBeCloseTo(140, 6);
    expect(landed.travel).toBe(1);

    // Continuity just before the boundary (same state, no visual jump).
    const justBefore = computeFlight({ ...baseInput, scrollY: 801.999 });
    expect(justBefore.phase).toBe("travel");
    expect(justBefore.x).toBeCloseTo(220, 2);
    expect(justBefore.y).toBeCloseTo(140, 2);
  });

  it("pins to the stage dock through the project phase", () => {
    const f = computeFlight({ ...baseInput, scrollY: 1500 });
    expect(f.phase).toBe("project");
    expect(f.x).toBe(220);
    expect(f.y).toBe(140);
    expect(f.strength).toBe(1);
  });

  it("carries a custom projects scale through travel, park and roam", () => {
    const landed = computeFlight({ ...baseInput, projectScale: 0.7, scrollY: 802 });
    expect(landed.phase).toBe("project");
    expect(landed.scale).toBeCloseTo(0.7, 6);
    const parked = computeFlight({ ...baseInput, projectScale: 0.7, scrollY: 1500 });
    expect(parked.scale).toBeCloseTo(0.7, 6);
    const roaming = computeFlight({ ...baseInput, projectScale: 0.7, scrollY: 2415 });
    expect(roaming.phase).toBe("roam");
    expect(roaming.scale).toBeCloseTo(0.7, 6);
  });

  it("hands over to roam instead of fading away after the last project row", () => {
    const start = computeFlight({ ...baseInput, scrollY: 2190 });
    expect(start.phase).toBe("roam");
    expect(start.strength).toBe(1);
    expect(start.x).toBe(220);
    expect(start.y).toBe(140);

    const later = computeFlight({ ...baseInput, scrollY: 5200 });
    expect(later.phase).toBe("roam");
    expect(later.strength).toBe(1);
  });
});

describe("computeRoamPose", () => {
  const legLength = 900 * 1.45;
  const radius = 100;
  const margin = 12;
  const leftX = radius + margin;
  const rightX = 1440 - radius - margin;
  const highY = radius + margin;
  const lowY = 900 - radius - margin;
  const input = {
    scrollY: 2190,
    roamStart: 2190,
    viewportW: 1440,
    viewportH: 900,
    dock: { x: leftX, y: highY },
    radius,
    margin,
  };
  const jumpMid = (leg: number) =>
    computeRoamPose({
      ...input,
      scrollY:
        2190 + legLength * (leg + ROAM_REST_FRACTION + (1 - ROAM_REST_FRACTION) / 2),
    });
  const atRest = (leg: number) =>
    computeRoamPose({ ...input, scrollY: 2190 + legLength * (leg + 0.05) });

  it("rests on the project dock at the start of roam", () => {
    const rest = computeRoamPose(input);
    expect(rest.x).toBe(leftX);
    expect(rest.y).toBe(highY);
    expect(rest.jump).toBe(0);
    expect(rest.progress).toBe(0);
    expect(rest.flip).toBe(0);
    expect(rest.leg).toBe(0);
  });

  it("leaps down the left gutter with a fully visible backflip", () => {
    const mid = jumpMid(0);
    expect(mid.x).toBeCloseTo(leftX, 5);
    expect(mid.y).toBeGreaterThan(highY);
    expect(mid.y).toBeLessThan(lowY);
    expect(mid.jump).toBeGreaterThan(0.9);
    expect(Math.abs(mid.flip)).toBeCloseTo(Math.PI, 1);
    expect(mid.side).toBe(-1);
  });

  it("rolls off the left edge and re-enters from the right, and vice versa", () => {
    // Leg 1: left-bottom → right-bottom.
    const beforeWrap = computeRoamPose({
      ...input,
      scrollY: 2190 + legLength * (1 + ROAM_REST_FRACTION + (1 - ROAM_REST_FRACTION) * 0.2),
    });
    expect(beforeWrap.x).toBeLessThan(leftX);
    expect(beforeWrap.x).toBeGreaterThan(-(radius + margin));
    expect(beforeWrap.y).toBeCloseTo(lowY, 5);

    const exiting = computeRoamPose({
      ...input,
      scrollY: 2190 + legLength * (1 + ROAM_REST_FRACTION + (1 - ROAM_REST_FRACTION) * 0.41),
    });
    expect(exiting.x).toBeLessThan(-radius);
    expect(exiting.x + radius).toBeLessThan(0);

    const entering = computeRoamPose({
      ...input,
      scrollY: 2190 + legLength * (1 + ROAM_REST_FRACTION + (1 - ROAM_REST_FRACTION) * 0.59),
    });
    expect(entering.x).toBeGreaterThan(1440 + radius + margin - 1);
    expect(entering.x - radius).toBeGreaterThan(1440);

    const mid = jumpMid(1);
    expect(mid.x).toBeGreaterThan(1440);
    expect(mid.side).toBe(1);

    // Leg 3: right-top → left-top wraps the other way.
    const topMid = jumpMid(3);
    expect(topMid.x).toBeLessThan(0);
    expect(topMid.side).toBe(-1);
    expect(computeRoamPose({
      ...input,
      scrollY: 2190 + legLength * (3 + ROAM_REST_FRACTION + (1 - ROAM_REST_FRACTION) * 0.2),
    }).x).toBeGreaterThan(rightX);
  });

  it("keeps orbit rotation continuous across leg and wrap boundaries", () => {
    const boundary = (leg: number) =>
      computeRoamPose({ ...input, scrollY: 2190 + legLength * leg });
    const endOfLeg0 = computeRoamPose({
      ...input,
      scrollY: 2190 + legLength * 0.999999,
    });
    const startOfLeg1 = boundary(1);
    expect(Math.abs(endOfLeg0.flip - startOfLeg1.flip)).toBeLessThan(0.01);
    const endOfLeg1 = computeRoamPose({
      ...input,
      scrollY: 2190 + legLength * 1.999999,
    });
    const startOfLeg2 = boundary(2);
    expect(Math.abs(endOfLeg1.flip - startOfLeg2.flip)).toBeLessThan(0.01);
    // Fractional orbit rings driven by the flip angle therefore never jump.
    for (const factor of [0.16, 0.32, 0.55, -0.72]) {
      expect(Math.abs(endOfLeg0.flip * factor - startOfLeg1.flip * factor)).toBeLessThan(0.1);
      expect(Math.abs(endOfLeg1.flip * factor - startOfLeg2.flip * factor)).toBeLessThan(0.1);
    }
    expect(startOfLeg1.flip).toBeCloseTo(Math.PI * 2, 4);
    expect(startOfLeg2.flip).toBeCloseTo(0, 4);
  });

  it("alternates gutter perches across the cycle", () => {
    const leg1 = atRest(1);
    const leg2 = atRest(2);
    const leg3 = atRest(3);
    const leg4 = atRest(4);
    expect(leg1.x).toBeCloseTo(leftX, 5);
    expect(leg1.y).toBeCloseTo(lowY, 5);
    expect(leg2.x).toBeCloseTo(rightX, 5);
    expect(leg2.y).toBeCloseTo(lowY, 5);
    expect(leg3.x).toBeCloseTo(rightX, 5);
    expect(leg3.y).toBeCloseTo(highY, 5);
    expect(leg4.x).toBeCloseTo(leftX, 5);
    expect(leg4.y).toBeCloseTo(highY, 5);
  });

  it("never crosses the central content column at any scroll position", () => {
    for (let step = 0; step <= 120; step++) {
      const pose = computeRoamPose({ ...input, scrollY: 2190 + step * 110 });
      const inLeftGutter = pose.x <= leftX + 0.001;
      const inRightGutter = pose.x >= rightX - 0.001;
      expect(inLeftGutter || inRightGutter).toBe(true);
    }
  });
});

describe("scene palette helpers", () => {
  it("parses 6- and 3-digit hex colors into 0..1 triplets", () => {
    expect(hexToRgb("#2563eb")).toEqual([37 / 255, 99 / 255, 235 / 255]);
    expect(hexToRgb("#fff")).toEqual([1, 1, 1]);
  });

  it("walks one shared accent sequence and loops after the 12-slot wheel", () => {
    for (const theme of ["light", "dark"] as const) {
      const accents = Array.from({ length: ACCENT_MAX_CYCLE }, (_, slot) =>
        accentHex(theme, slot)
      );
      for (const accent of accents) {
        expect(accent).toMatch(/^#[0-9a-f]{6}$/i);
      }
      expect(new Set(accents).size).toBe(ACCENT_MAX_CYCLE);
      // Deterministic for the same slot, and slot 0 is the brand-blue base.
      expect(accentHex(theme, 4)).toBe(accents[4]);
      expect(accentHex(theme, 0)).toBe(accents[0]);
      // Long lists / hashes wrap around the same wheel.
      expect(accentHex(theme, ACCENT_MAX_CYCLE)).toBe(accents[0]);
      expect(accentHex(theme, ACCENT_MAX_CYCLE + 3)).toBe(accents[3]);
      expect(accentHex(theme, -1)).toBe(accents[ACCENT_MAX_CYCLE - 1]);
      expect(normalizeAccentSlot(ACCENT_MAX_CYCLE + 5)).toBe(5);
    }
    // Theme-specific lightness/chroma keep accents legible on paper vs dark.
    expect(accentHex("light", 2)).not.toBe(accentHex("dark", 2));
    // The sequence is ordered, not hash-scattered: adjacent slots differ.
    expect(accentHex("light", 0)).not.toBe(accentHex("light", 1));
  });
});

describe("easeInOutCubic", () => {
  it("hits exact endpoints and midpoint", () => {
    expect(easeInOutCubic(-1)).toBe(0);
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(2)).toBe(1);
  });
});

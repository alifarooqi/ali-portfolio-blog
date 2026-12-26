import { describe, expect, it } from "vitest";
import { computeFlight, easeInOutCubic, getFlightWindows, type FlightInput } from "./flyPath";
import { hexToRgb, SCENE_PALETTE } from "./scenePalette";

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
      exitStart: 2190,
      exitEnd: 2640,
    });
  });

  it("keeps windows ordered even for a very short page", () => {
    const w = getFlightWindows({
      viewportH: 900,
      projectsTopDoc: 100,
      projectsBottomDoc: 150,
    });
    expect(w.travelEnd).toBeGreaterThan(w.travelStart);
    expect(w.exitStart).toBeGreaterThan(w.travelEnd);
    expect(w.exitEnd).toBeGreaterThan(w.exitStart);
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

  it("fades and lifts away during the exit phase", () => {
    const start = computeFlight({ ...baseInput, scrollY: 2190 });
    expect(start.phase).toBe("project");
    expect(start.strength).toBe(1);

    const mid = computeFlight({ ...baseInput, scrollY: 2415 });
    expect(mid.phase).toBe("exit");
    expect(mid.strength).toBeCloseTo(0.5, 6);
    // exitX = min(90, 1440 * 0.06) = 86.4
    expect(mid.x).toBeCloseTo(220 + 86.4 * 0.5, 1);
    expect(mid.y).toBeCloseTo(140 - 84 * 0.5, 1);
    expect(mid.scale).toBeCloseTo(0.89, 2);

    const end = computeFlight({ ...baseInput, scrollY: 2640 });
    expect(end.phase).toBe("gone");
    expect(end.strength).toBe(0);

    const justBefore = computeFlight({ ...baseInput, scrollY: 2639.999 });
    expect(justBefore.phase).toBe("exit");
    expect(justBefore.strength).toBeCloseTo(0, 3);
    expect(justBefore.x).toBeCloseTo(end.x, 1);
    expect(justBefore.y).toBeCloseTo(end.y, 1);
  });
});

describe("scene palette helpers", () => {
  it("parses 6- and 3-digit hex colors into 0..1 triplets", () => {
    expect(hexToRgb("#2563eb")).toEqual([37 / 255, 99 / 255, 235 / 255]);
    expect(hexToRgb("#fff")).toEqual([1, 1, 1]);
  });

  it("defines an accent for every project whether the list is 3 or more", () => {
    for (const theme of [SCENE_PALETTE.light, SCENE_PALETTE.dark]) {
      expect(theme.accents.length).toBeGreaterThanOrEqual(3);
      for (const accent of theme.accents) {
        expect(accent).toMatch(/^#[0-9a-f]{6}$/i);
      }
    }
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

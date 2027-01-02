import { describe, expect, it } from "vitest";
import {
  POLY_EVENTS,
  POLY_MOTION_TARGETS,
  POLY_STATES,
  createPolyMachine,
  isPolyState,
  polyReducer,
  staticPoseForState,
  type PolyEvent,
  type PolyMachineContext,
} from "./polyMachine";

const send = (context: PolyMachineContext, ...events: PolyEvent[]) =>
  events.reduce((current, event) => polyReducer(current, event), context);

describe("polyReducer", () => {
  it("starts idle and bumps revision only when state actually changes", () => {
    const idle = createPolyMachine();
    expect(idle).toMatchObject({ state: "idle", restoreTo: "idle" });
    expect(polyReducer(idle, "RESOLVE")).toBe(idle);
    expect(polyReducer(idle, "SETTLE")).toBe(idle);
    expect(polyReducer(idle, "RESTORE")).toBe(idle);
    expect(polyReducer(idle, "RESET")).toBe(idle);
  });

  it("walks the thinking flow: PROMPT → thinking, RESOLVE → idle", () => {
    const thinking = send(createPolyMachine(), "PROMPT");
    expect(thinking.state).toBe("thinking");
    expect(thinking.revision).toBe(1);
    // Re-prompting while already thinking is a no-op.
    expect(polyReducer(thinking, "PROMPT")).toBe(thinking);

    const resolved = polyReducer(thinking, "RESOLVE");
    expect(resolved.state).toBe("idle");
    expect(resolved.revision).toBe(2);
  });

  it("allows SUCCEED from idle and thinking, and replays while already successful", () => {
    const fromIdle = send(createPolyMachine(), "SUCCEED");
    expect(fromIdle.state).toBe("success");
    expect(fromIdle.restoreTo).toBe("success");

    const fromThinking = send(createPolyMachine(), "PROMPT", "SUCCEED");
    expect(fromThinking.state).toBe("success");

    const replay = send(fromIdle, "SUCCEED");
    expect(replay.state).toBe("success");
    expect(replay.revision).toBe(fromIdle.revision + 1);

    expect(polyReducer(fromIdle, "SETTLE").state).toBe("idle");
  });

  it("remembers what to restore when minimized", () => {
    const idleMin = send(createPolyMachine(), "MINIMIZE");
    expect(idleMin.state).toBe("minimized");
    expect(idleMin.restoreTo).toBe("idle");
    expect(polyReducer(idleMin, "RESTORE").state).toBe("idle");
    // MINIMIZE while already minimized is a no-op.
    expect(polyReducer(idleMin, "MINIMIZE")).toBe(idleMin);

    const thinkingMin = send(createPolyMachine(), "PROMPT", "MINIMIZE");
    expect(thinkingMin.state).toBe("minimized");
    expect(thinkingMin.restoreTo).toBe("thinking");
    expect(polyReducer(thinkingMin, "RESTORE").state).toBe("thinking");

    const successMin = send(createPolyMachine(), "SUCCEED", "MINIMIZE");
    expect(successMin.restoreTo).toBe("success");
    expect(polyReducer(successMin, "RESTORE").state).toBe("success");
  });

  it("ignores invalid transitions while minimized or from the wrong state", () => {
    const minimized = send(createPolyMachine(), "MINIMIZE");
    expect(polyReducer(minimized, "PROMPT")).toBe(minimized);
    expect(polyReducer(minimized, "RESOLVE")).toBe(minimized);
    expect(polyReducer(minimized, "SUCCEED")).toBe(minimized);
    expect(polyReducer(minimized, "SETTLE")).toBe(minimized);

    // RESET always returns to idle from anywhere.
    expect(send(minimized, "RESET").state).toBe("idle");
    expect(send(createPolyMachine(), "SUCCEED", "RESET")).toMatchObject({
      state: "idle",
      restoreTo: "idle",
    });

    // Every declared event is accepted without throwing.
    for (const state of POLY_STATES) {
      for (const event of POLY_EVENTS) {
        const start = createPolyMachine(state);
        const next = polyReducer(start, event);
        expect(isPolyState(next.state)).toBe(true);
      }
    }
  });

  it("builds a usable machine from a non-idle initial state", () => {
    const success = createPolyMachine("success");
    expect(success.state).toBe("success");
    expect(success.restoreTo).toBe("success");
    const minimized = createPolyMachine("minimized");
    expect(minimized.restoreTo).toBe("idle");
  });
});

describe("Poly motion targets", () => {
  it("defines targets for every state with distinct silhouettes", () => {
    for (const state of POLY_STATES) {
      const targets = POLY_MOTION_TARGETS[state];
      expect(Number.isFinite(targets.orbitRate)).toBe(true);
      expect(targets.orbitRate).toBeGreaterThan(0);
      expect(targets.glow).toBeGreaterThan(0.5);
    }

    expect(POLY_MOTION_TARGETS.thinking.mouthO).toBe(1);
    expect(POLY_MOTION_TARGETS.thinking.lookX).toBeGreaterThan(0.4);
    expect(POLY_MOTION_TARGETS.thinking.browLeft).toBeGreaterThan(
      POLY_MOTION_TARGETS.thinking.browRight
    );

    expect(POLY_MOTION_TARGETS.success.happy).toBe(1);
    expect(POLY_MOTION_TARGETS.success.mouthOpen).toBe(1);
    expect(POLY_MOTION_TARGETS.success.orbitRate).toBeGreaterThan(
      POLY_MOTION_TARGETS.idle.orbitRate
    );

    expect(POLY_MOTION_TARGETS.minimized.minimized).toBe(1);
    expect(POLY_MOTION_TARGETS.idle.minimized).toBe(0);
  });

  it("provides deterministic static poses for reduced motion", () => {
    for (const state of POLY_STATES) {
      const first = staticPoseForState(state);
      const second = staticPoseForState(state);
      expect(first).toEqual(second);
      expect(first.targets).toBe(POLY_MOTION_TARGETS[state]);
      expect(Number.isFinite(first.orbitAngle)).toBe(true);
    }
  });
});

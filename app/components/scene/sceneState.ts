import { hexToRgb, projectAccentHex, type Rgb } from "./scenePalette";

/**
 * Tiny mutable bridge between the DOM/React side (ProjectSection), the
 * Three.js object layer and the raw WebGL2 background shader.
 *
 * Deliberately not React state: the object writes screen-space values every
 * frame, and the background reads them inside its own RAF loop. Both
 * consumers mutate/read synchronously without re-rendering anything.
 */
export interface SceneVisual {
  /** Screen-space position in GL convention: x right, y up, both 0..1. */
  x: number;
  y: number;
  /** 0 = object not on screen (background looks exactly as it always did). */
  strength: number;
  /** Current smoothed accent (0..1 RGB) emitted by the object. */
  accent: Rgb;
}

const initialAccent = hexToRgb(projectAccentHex("light", 0, 1));

export const sceneVisual: SceneVisual = {
  x: 0.5,
  y: 0.5,
  strength: 0,
  accent: [...initialAccent],
};

let activeProjectIndex = 0;
let projectCount = 1;

export function setActiveProjectIndex(index: number): void {
  activeProjectIndex = Number.isFinite(index) ? Math.max(0, Math.trunc(index)) : 0;
}

export function getActiveProjectIndex(): number {
  return activeProjectIndex;
}

/**
 * Number of projects the Projects section rendered. Runtime accent generation
 * spreads hues around the wheel relative to this count, so changing the
 * project list redistributes colours without editing the palette.
 */
export function setProjectCount(count: number): void {
  projectCount = Number.isFinite(count) ? Math.max(1, Math.trunc(count)) : 1;
}

export function getProjectCount(): number {
  return projectCount;
}

export function resetSceneVisual(): void {
  sceneVisual.x = 0.5;
  sceneVisual.y = 0.5;
  sceneVisual.strength = 0;
  sceneVisual.accent = [...initialAccent];
}

import { describe, expect, it } from "vitest";
import {
  POLY_CAGE,
  POLY_CORE,
  convexHull,
  cross3,
  dot3,
  normalize3,
  rotate3,
  smoothstep,
  sub3,
} from "./polyGeometry";

describe("Poly core geometry", () => {
  it("is a subdivided icosahedron: 42 vertices / 80 facets", () => {
    expect(POLY_CORE.verts).toHaveLength(42);
    expect(POLY_CORE.faces).toHaveLength(80);
    expect(POLY_CORE.normals).toHaveLength(80);
  });

  it("keeps carved vertices near the unit sphere and normals outward", () => {
    for (const vertex of POLY_CORE.verts) {
      const radius = Math.hypot(vertex.x, vertex.y, vertex.z);
      expect(radius).toBeGreaterThan(0.95);
      expect(radius).toBeLessThan(1.07);
    }
    POLY_CORE.faces.forEach(([a, b, c], index) => {
      const normal = normalize3(
        cross3(sub3(POLY_CORE.verts[b], POLY_CORE.verts[a]), sub3(POLY_CORE.verts[c], POLY_CORE.verts[a]))
      );
      const centroid = normalize3({
        x: POLY_CORE.verts[a].x + POLY_CORE.verts[b].x + POLY_CORE.verts[c].x,
        y: POLY_CORE.verts[a].y + POLY_CORE.verts[b].y + POLY_CORE.verts[c].y,
        z: POLY_CORE.verts[a].z + POLY_CORE.verts[b].z + POLY_CORE.verts[c].z,
      });
      expect(dot3(normal, centroid)).toBeGreaterThan(0);
      expect(dot3(POLY_CORE.normals[index], centroid)).toBeGreaterThan(0);
    });
  });
});

describe("Poly cage geometry", () => {
  it("has the 12 vertices and 30 unique edges of an icosahedron", () => {
    expect(POLY_CAGE.nodes).toHaveLength(12);
    expect(POLY_CAGE.edges).toHaveLength(30);
    const keys = new Set(POLY_CAGE.edges.map(([a, b]) => `${a}-${b}`));
    expect(keys.size).toBe(30);
    for (const [a, b] of POLY_CAGE.edges) {
      expect(a).toBeLessThan(b);
      const length = Math.hypot(
        POLY_CAGE.nodes[a].x - POLY_CAGE.nodes[b].x,
        POLY_CAGE.nodes[a].y - POLY_CAGE.nodes[b].y,
        POLY_CAGE.nodes[a].z - POLY_CAGE.nodes[b].z
      );
      // Regular icosahedron edge length at r = 1.34 is ~1.41 before the 2–3% squash.
      expect(length).toBeGreaterThan(1.3);
      expect(length).toBeLessThan(1.55);
    }
    for (const phase of POLY_CAGE.phases) {
      expect(phase).toBeGreaterThanOrEqual(0);
      expect(phase).toBeLessThan(1);
    }
  });
});

describe("geometry helpers", () => {
  it("rotates around X, then Y, then Z", () => {
    const p = rotate3({ x: 1, y: 0, z: 0 }, { x: 0.3, y: Math.PI / 2, z: 0 });
    expect(p.x).toBeCloseTo(0, 6);
    expect(p.y).toBeCloseTo(0, 6);
    expect(p.z).toBeCloseTo(-1, 6);
  });

  it("computes a convex hull that drops interior points and duplicates", () => {
    const hull = convexHull([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
      { x: 0, y: 2 },
      { x: 1, y: 1 },
      { x: 0, y: 0 },
    ]);
    expect(hull).toHaveLength(4);
    expect(hull).not.toContainEqual({ x: 1, y: 1 });
  });

  it("smoothstep clamps and eases", () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBeCloseTo(0.5, 6);
    expect(smoothstep(0, 1, 2)).toBe(1);
  });
});

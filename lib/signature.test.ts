import { describe, expect, it } from "vitest";

import { signatureAspectRatio, signatureStrokeWidth } from "./signature";

describe("signatureStrokeWidth", () => {
  it("scales to 1/100th of the longest axis", () => {
    expect(signatureStrokeWidth("0 0 434 365")).toBe(4.34);
    expect(signatureStrokeWidth("0 0 600 240")).toBe(6);
    expect(signatureStrokeWidth("0 0 100 100")).toBe(1);
    expect(signatureStrokeWidth("0 0 1000 200")).toBe(10);
  });

  it("accepts comma and mixed separators", () => {
    expect(signatureStrokeWidth("0,0,434,365")).toBe(4.34);
    expect(signatureStrokeWidth("0, 0, 434, 365")).toBe(4.34);
  });

  it("ignores negative origins when finding the longest axis", () => {
    expect(signatureStrokeWidth("-10 -20 400 300")).toBe(4);
  });

  it("falls back to 1 for an empty viewBox", () => {
    expect(signatureStrokeWidth("")).toBe(1);
    expect(signatureStrokeWidth("   ")).toBe(1);
  });

  it("skips unparseable entries rather than returning NaN", () => {
    expect(signatureStrokeWidth("0 0 nope 365")).toBe(3.65);
  });
});

describe("signatureAspectRatio", () => {
  it("returns width / height", () => {
    expect(signatureAspectRatio("0 0 600 240")).toBe(2.5);
    expect(signatureAspectRatio("0 0 100 100")).toBe(1);
    expect(signatureAspectRatio("0 0 1000 200")).toBe(5);
  });

  it("accepts comma separators", () => {
    expect(signatureAspectRatio("0,0,600,240")).toBe(2.5);
  });

  it("falls back to square for missing or malformed viewBoxes", () => {
    expect(signatureAspectRatio("")).toBe(1);
    expect(signatureAspectRatio("0 0 600")).toBe(1);
  });

  it("falls back to square for a zero extent", () => {
    expect(signatureAspectRatio("0 0 600 0")).toBe(1);
    expect(signatureAspectRatio("0 0 0 240")).toBe(1);
  });
});

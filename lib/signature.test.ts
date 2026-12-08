import { describe, expect, it } from "vitest";

import { signatureStrokeWidth } from "./signature";

describe("signatureStrokeWidth", () => {
  it("scales to 1/100th of the longest axis", () => {
    // The template's shipped viewBox.
    expect(signatureStrokeWidth("0 0 434 365")).toBe(4.34);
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

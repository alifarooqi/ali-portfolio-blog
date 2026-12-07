import { describe, expect, it } from "vitest";

import { isInternalNavLink, normalizePath } from "./pageTransition";

const ORIGIN = "https://example.com";

// Convenience wrapper so each case only states what it is testing.
function eligible(
  href: string | null | undefined,
  overrides: Partial<Parameters<typeof isInternalNavLink>[0]> = {}
) {
  return isInternalNavLink({
    href,
    currentPath: "/",
    origin: ORIGIN,
    ...overrides,
  });
}

describe("normalizePath", () => {
  it("strips trailing slashes", () => {
    expect(normalizePath("/blog/")).toBe("/blog");
    expect(normalizePath("/blog///")).toBe("/blog");
  });

  it("keeps the root path as a single slash", () => {
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("")).toBe("/");
  });

  it("leaves un-slashed paths untouched", () => {
    expect(normalizePath("/blog/post")).toBe("/blog/post");
  });
});

describe("isInternalNavLink", () => {
  it("accepts a same-origin relative link to another route", () => {
    expect(eligible("/blog")).toBe(true);
    expect(eligible("/blog/some-post")).toBe(true);
  });

  it("accepts a same-origin absolute URL", () => {
    expect(eligible("https://example.com/blog")).toBe(true);
  });

  it("rejects missing or empty hrefs", () => {
    expect(eligible(null)).toBe(false);
    expect(eligible(undefined)).toBe(false);
    expect(eligible("")).toBe(false);
  });

  it("rejects cross-origin links", () => {
    expect(eligible("https://medium.com/@someone")).toBe(false);
    expect(eligible("//evil.example.com/blog")).toBe(false);
  });

  it("rejects non-http schemes", () => {
    expect(eligible("mailto:hi@example.com")).toBe(false);
    expect(eligible("tel:+85212345678")).toBe(false);
    expect(eligible("javascript:alert(1)")).toBe(false);
  });

  it("rejects bare hash anchors", () => {
    expect(eligible("#projects")).toBe(false);
    expect(eligible("#")).toBe(false);
  });

  it("rejects links that do not change the route", () => {
    expect(eligible("/")).toBe(false);
    expect(eligible("/blog/", { currentPath: "/blog" })).toBe(false);
    expect(eligible("/?page=2")).toBe(false);
  });

  it("rejects new-tab and download links", () => {
    expect(eligible("/blog", { target: "_blank" })).toBe(false);
    expect(eligible("/blog", { download: true })).toBe(false);
  });

  it("allows an explicit _self target", () => {
    expect(eligible("/blog", { target: "_self" })).toBe(true);
  });

  it("rejects modifier and non-primary clicks", () => {
    expect(eligible("/blog", { modifier: true })).toBe(false);
    expect(eligible("/blog", { button: 1 })).toBe(false);
    expect(eligible("/blog", { button: 2 })).toBe(false);
  });
});

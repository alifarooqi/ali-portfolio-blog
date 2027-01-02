import { expect, test, type Locator, type Page } from "@playwright/test";

// Mirrors the accepted non-fatal console errors in smoke.spec.ts and
// projects-scroll-story.spec.ts.
const ACCEPTED_ERROR_PATTERNS = [
  /Failed to load resource.*404/i,
  /Refused to execute script from.*_vercel/i,
];

function collectUnexpectedConsoleErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (err) => errors.push(`pageerror: ${err.message}`));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    if (ACCEPTED_ERROR_PATTERNS.some((re) => re.test(text))) return;
    errors.push(`console.error: ${text}`);
  });
  return errors;
}

/** True when any sampled pixel on a canvas has non-zero alpha. */
async function canvasHasInk(locator: Locator) {
  return locator.evaluate((element) => {
    const canvas = element.querySelector("canvas") as HTMLCanvasElement | null;
    if (!canvas) return false;
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    const { width, height } = canvas;
    const data = ctx.getImageData(0, 0, width, height).data;
    const step = Math.max(1, Math.floor((width * height) / 5000));
    for (let pixel = 0; pixel < width * height; pixel += step) {
      if (data[pixel * 4 + 3] > 8) return true;
    }
    return false;
  });
}

test.describe("Glassmorphic Poly lab", () => {
  test("drives idle → thinking → success → minimized → restored with live canvases", async ({
    page,
  }) => {
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/poly");

    const hero = page.locator(".polylab__stage .gpoly");
    await expect(hero).toHaveAttribute("data-motion", "animated", { timeout: 6000 });
    await expect(hero).toHaveAttribute("data-state", "idle");
    await expect(hero).toHaveAttribute("data-backdrop", "true");
    await expect(page.getByTestId("poly-state")).toContainText("state: idle");
    await expect.poll(() => canvasHasInk(page.locator(".polylab__stage"))).toBe(true);

    const buttons = page.locator(".polylab__states");
    await buttons.getByRole("button", { name: "Thinking", exact: true }).click();
    await expect(hero).toHaveAttribute("data-state", "thinking");
    await expect(buttons.getByRole("button", { name: "Thinking", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
    await expect(page.getByTestId("poly-state")).toContainText("state: thinking");

    await buttons.getByRole("button", { name: "Success", exact: true }).click();
    await expect(hero).toHaveAttribute("data-state", "success");
    await expect(page.getByTestId("poly-state")).toContainText("state: success");

    await buttons.getByRole("button", { name: "Minimized", exact: true }).click();
    await expect(hero).toHaveAttribute("data-state", "minimized");
    await expect(hero).toHaveAttribute("data-minimized", "true");

    // MINIMIZE remembers the prior state; RESTORE resumes it.
    await page.getByRole("button", { name: /Restore → success/ }).click();
    await expect(hero).toHaveAttribute("data-state", "success");

    // Idle resets the machine after a success state.
    await buttons.getByRole("button", { name: "Idle", exact: true }).click();
    await expect(hero).toHaveAttribute("data-state", "idle");

    expect(errors).toEqual([]);
  });

  test("renders 40px–128px tiles in both themes with non-empty canvases", async ({ page }) => {
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/poly");
    await expect(page.locator(".polylab__stage .gpoly")).toHaveAttribute(
      "data-motion",
      "animated",
      { timeout: 6000 }
    );

    for (const theme of ["dark", "light"] as const) {
      const strip = page.locator(`.polylab__strip--${theme}`);
      const sizes = await strip
        .locator(".polylab__strip-row:not(.polylab__strip-row--transparent) .gpoly")
        .evaluateAll((elements) =>
          elements.map((element) => Math.round(element.getBoundingClientRect().width))
        );
      expect(sizes).toEqual([40, 48, 64, 96, 128]);
      await expect(strip.locator(".gpoly[data-theme]").first()).toHaveAttribute("data-theme", theme);
    }

    // 40px dark and light tiles both paint actual pixels.
    const smallestDark = page.locator(".polylab__strip--dark .polylab__sample .gpoly").first();
    const smallestLight = page.locator(".polylab__strip--light .polylab__sample .gpoly").first();
    expect(await smallestDark.evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(
      40
    );
    await expect.poll(() => canvasHasInk(smallestDark)).toBe(true);
    await expect.poll(() => canvasHasInk(smallestLight)).toBe(true);

    // Light theme should stay bright (no dark vignette muddying the tile).
    const corner = await smallestLight.evaluate((element) => {
      const canvas = element.querySelector("canvas") as HTMLCanvasElement;
      const ctx = canvas.getContext("2d")!;
      const pixel = ctx.getImageData(Math.floor(canvas.width * 0.5), 4, 1, 1).data;
      return { r: pixel[0], g: pixel[1], b: pixel[2], a: pixel[3] };
    });
    expect(corner.a).toBeGreaterThan(200);
    expect(corner.r).toBeGreaterThan(200);
    expect(corner.g).toBeGreaterThan(210);
    expect(corner.b).toBeGreaterThan(225);

    expect(errors).toEqual([]);
  });

  test("stacks controls and tiles on a narrow viewport without horizontal scroll", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/poly");
    await expect(page.locator(".polylab__stage .gpoly")).toHaveAttribute("data-motion", "animated", {
      timeout: 6000,
    });

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);

    // The hero mascot scales down with its stage instead of clipping.
    const stageBox = await page.locator(".polylab__stage").boundingBox();
    const heroBox = await page.locator(".polylab__stage-inner").boundingBox();
    expect(stageBox).not.toBeNull();
    expect(heroBox).not.toBeNull();
    expect(heroBox!.width).toBeLessThanOrEqual(stageBox!.width);
    expect(errors).toEqual([]);
  });
});

test.describe("Glassmorphic Poly reduced motion", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("renders static canonical poses with no animated canvases; state changes still repaint", async ({
    page,
  }) => {
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/poly");

    const hero = page.locator(".polylab__stage .gpoly");
    await expect(hero).toHaveAttribute("data-state", "idle");
    await expect(hero).toHaveAttribute("data-motion", "reduced");
    await expect.poll(() => canvasHasInk(page.locator(".polylab__stage"))).toBe(true);

    // Every Poly on the page (hero + both strips) is in static mode.
    const motionStates = await page
      .locator(".gpoly")
      .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-motion")));
    expect(motionStates.length).toBeGreaterThan(10);
    expect(new Set(motionStates)).toEqual(new Set(["reduced"]));

    await expect(page.locator(".polylab__hint").first()).toContainText("Reduced motion is on");

    await page
      .locator(".polylab__states")
      .getByRole("button", { name: "Success", exact: true })
      .click();
    await expect(hero).toHaveAttribute("data-state", "success");
    await expect(hero).toHaveAttribute("data-motion", "reduced");
    await expect.poll(() => canvasHasInk(page.locator(".polylab__stage"))).toBe(true);

    expect(errors).toEqual([]);
  });
});

import { expect, test, type Page } from "@playwright/test";

// Mirrors the accepted non-fatal console errors in smoke.spec.ts.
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

/** Put the row's vertical centre at the viewport's centre (the reading line). */
async function scrollToRowCenter(page: Page, index: number) {
  await page.evaluate((idx) => {
    const row = document.querySelectorAll(".project-row")[idx] as HTMLElement | undefined;
    if (!row) return;
    const rect = row.getBoundingClientRect();
    window.scrollTo(0, rect.top + window.scrollY - (window.innerHeight - rect.height) / 2);
  }, index);
  // Section's own `.section-active` transform transition lasts .3s; let it
  // (and the observer-driven state) settle before measuring sticky geometry.
  await page.waitForTimeout(400);
}

test.describe("projects scrollytelling", () => {
  test("sticky stage tracks the project row at the reading line", async ({ page }) => {
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/");

    await expect(page.locator("section#projects h2")).toHaveText("Projects");

    const rows = page.locator(".project-row");
    const projectCount = await rows.count();
    expect(projectCount).toBeGreaterThan(1);
    const dots = page.locator(".project-stage__dot");
    await expect(page.locator(".project-stage")).toBeVisible();
    await expect(dots).toHaveCount(projectCount);

    // Every project is real, readable DOM — not canvas-only content.
    const titles = await page
      .locator(".project-row__title")
      .evaluateAll((els) => els.map((el) => (el.textContent ?? "").trim()));
    expect(titles).toHaveLength(projectCount);
    expect(titles.every((title) => title.length > 0)).toBe(true);
    const firstRowLinks = rows.first().locator(".project-row__link");
    expect(await firstRowLinks.count()).toBeGreaterThan(0);
    expect(await firstRowLinks.first().getAttribute("href")).toMatch(/^https?:\/\//);

    // The first non-selected row and the last row both sit under the pinned stage.
    const secondIndex = projectCount > 2 ? 1 : projectCount - 1;
    const lastIndex = projectCount - 1;
    await scrollToRowCenter(page, secondIndex);
    await expect(page.locator(".project-story")).toHaveAttribute(
      "data-active-index",
      String(secondIndex)
    );
    await expect(page.locator("#projects .section-content")).toHaveCSS("opacity", "1");
    await expect(rows.nth(secondIndex)).toHaveClass(/is-active/);
    await expect(dots.nth(secondIndex)).toHaveAttribute("aria-current", "true");
    const stageTopAtSecond = await page
      .locator(".project-stage")
      .evaluate((el) => Math.round(el.getBoundingClientRect().top));
    await expect(page.locator(".project-stage")).toHaveCSS("position", "sticky");

    await scrollToRowCenter(page, lastIndex);
    await expect(page.locator(".project-story")).toHaveAttribute(
      "data-active-index",
      String(lastIndex)
    );
    await expect(rows.nth(lastIndex)).toHaveClass(/is-active/);
    await expect(rows.nth(secondIndex)).not.toHaveClass(/is-active/);
    await expect(dots.nth(lastIndex)).toHaveAttribute("aria-current", "true");
    await expect(dots.nth(secondIndex)).not.toHaveAttribute("aria-current", "true");
    const stageTopAtLast = await page
      .locator(".project-stage")
      .evaluate((el) => Math.round(el.getBoundingClientRect().top));

    // Sticky: the stage stays pinned near the top while the page scrolls by
    // hundreds of pixels. (Allow a few px for Section's -5px active shift,
    // plus the natural release when the taller portrait stage reaches the
    // bottom of the list container on the final row.)
    expect(stageTopAtLast).toBeGreaterThan(30);
    expect(stageTopAtLast).toBeLessThan(180);
    expect(Math.abs(stageTopAtLast - stageTopAtSecond)).toBeLessThanOrEqual(40);

    // Active stage image has swapped to the last project's cover.
    const stageImages = page.locator(".project-stage__image");
    await expect(stageImages).toHaveCount(projectCount);
    await expect(stageImages.nth(lastIndex)).toHaveClass(/is-active/);
    if (lastIndex !== 0) {
      await expect(stageImages.nth(0)).not.toHaveClass(/is-active/);
    }

    expect(errors).toEqual([]);
  });

  test("project covers keep their ratio and the parked core clears the stage", async ({ page }) => {
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/");
    await scrollToRowCenter(page, 1);
    await expect(page.locator(".fly-object-layer")).toHaveAttribute("data-phase", "project");

    await expect
      .poll(() =>
        page
          .locator(".project-stage__image.is-active")
          .evaluate((el: HTMLImageElement) => el.naturalWidth)
      )
      .toBeGreaterThan(0);

    const geometry = await page.evaluate(() => {
      const rect = (selector: string) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {
          left: r.left,
          right: r.right,
          top: r.top,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        };
      };
      const image = document.querySelector(
        ".project-stage__image.is-active"
      ) as HTMLImageElement | null;
      return {
        stage: rect(".project-stage"),
        media: rect(".project-stage__media"),
        controls: rect(".project-stage__controls"),
        dock: rect('[data-fly-anchor="projects"]'),
        viewport: { width: window.innerWidth, height: window.innerHeight },
        intrinsic: image ? image.naturalWidth / image.naturalHeight : null,
      };
    });

    // The stage frame follows each cover's intrinsic aspect ratio (within 5%
    // so a rounded config ratio like 3 / 2 still fits placeholder art).
    const media = geometry.media!;
    const intrinsic = geometry.intrinsic!;
    expect(Math.abs(media.width / media.height - intrinsic) / intrinsic).toBeLessThan(0.05);

    // Controls stay above the fold on the default 1280×720 viewport.
    expect(geometry.controls!.bottom).toBeLessThanOrEqual(geometry.viewport.height + 1);

    // Projects corner dock is top-left (upper reading half); the stage starts
    // clear of it.
    expect(geometry.dock!.left).toBeLessThanOrEqual(1);
    expect(geometry.dock!.top).toBeLessThanOrEqual(1);
    expect(geometry.stage!.left).toBeGreaterThan(geometry.dock!.left + 20);

    expect(errors).toEqual([]);
  });

  test("chapter rail scrolls the chosen project to centre; fast scrolling is never trapped", async ({
    page,
  }) => {
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/");

    const dots = page.locator(".project-stage__dot");
    const projectCount = await dots.count();
    expect(projectCount).toBeGreaterThan(1);
    const lastIndex = projectCount - 1;
    await dots.nth(lastIndex).click();

    await expect(page.locator(".project-story")).toHaveAttribute(
      "data-active-index",
      String(lastIndex)
    );
    await expect(dots.nth(lastIndex)).toHaveAttribute("aria-current", "true");
    await expect
      .poll(
        async () =>
          page.evaluate((index) => {
            const row = document.querySelectorAll(".project-row")[index] as HTMLElement;
            const rect = row.getBoundingClientRect();
            return Math.abs(rect.top + rect.height / 2 - window.innerHeight / 2);
          }, lastIndex),
        { timeout: 4000 }
      )
      .toBeLessThan(120);

    // A fast wheel fling from the top must pass the whole Projects runway and
    // reach the rest of the page (no wheel/touch interception, no per-project
    // pinning).
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.mouse.move(640, 360);
    await page.mouse.wheel(0, 12000);

    const aboutTop = await page.evaluate(
      () => document.getElementById("about")!.getBoundingClientRect().top + window.scrollY
    );
    await expect
      .poll(async () => page.evaluate(() => window.scrollY), { timeout: 4000 })
      .toBeGreaterThan(aboutTop);

    expect(errors).toEqual([]);
  });

  test("flying object layer follows hero → projects → roaming companion and unmounts off-home", async ({
    page,
  }) => {
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/");

    const layer = page.locator(".fly-object-layer");
    await expect(layer).toHaveCount(1);
    await expect(layer).toHaveAttribute("data-phase", "hero", { timeout: 6000 });
    await expect
      .poll(async () =>
        layer.locator("canvas").evaluate((el: HTMLCanvasElement) => el.width * el.height)
      )
      .toBeGreaterThan(0);

    await scrollToRowCenter(page, 1);
    await expect(layer).toHaveAttribute("data-phase", "project");

    // Past Projects the object no longer fades away: it stays on screen as a
    // roaming companion through the remaining home sections.
    const pastProjects = await page.evaluate(() => {
      const section = document.getElementById("projects")!;
      const rect = section.getBoundingClientRect();
      return rect.bottom + window.scrollY - window.innerHeight * 0.15;
    });
    await page.evaluate((y) => window.scrollTo(0, y), pastProjects);
    await expect(layer).toHaveAttribute("data-phase", "roam");
    const canvasOpacity = () =>
      layer
        .locator("canvas")
        .evaluate((el: HTMLCanvasElement) => Number(getComputedStyle(el).opacity));
    await expect.poll(canvasOpacity).toBeGreaterThan(0.7);

    for (const sectionId of ["about", "experience", "review", "contact"]) {
      await page.evaluate((id) => {
        const section = document.getElementById(id);
        if (!section) return;
        const rect = section.getBoundingClientRect();
        window.scrollTo(0, rect.top + window.scrollY + window.innerHeight * 0.6);
      }, sectionId);
      await expect(layer).toHaveAttribute("data-phase", "roam");
      await expect.poll(canvasOpacity).toBeGreaterThan(0.7);
    }

    // Scrolling back up brings it back to the hero anchor.
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(layer).toHaveAttribute("data-phase", "hero");

    // The layer only exists on the home page.
    await page.goto("/blog");
    await expect(page.locator(".fly-object-layer")).toHaveCount(0);
    await page.goto("/");
    await expect(page.locator(".fly-object-layer")).toHaveAttribute("data-phase", "hero", {
      timeout: 6000,
    });

    expect(errors).toEqual([]);
  });

  test("still works with WebGL unavailable (shader fallback, no object layer, full content)", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (
        this: HTMLCanvasElement,
        type: string,
        ...args: unknown[]
      ) {
        if (type === "webgl" || type === "webgl2" || type === "experimental-webgl") return null;
        return (original as (...rest: unknown[]) => unknown).apply(this, [type, ...args]);
      } as typeof HTMLCanvasElement.prototype.getContext;
    });

    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/");

    await expect(page.locator(".shader-background__fallback")).toHaveCount(1);
    const rows = page.locator(".project-row");
    expect(await rows.count()).toBeGreaterThan(1);

    await scrollToRowCenter(page, 1);
    await expect(page.locator(".project-story")).toHaveAttribute("data-active-index", "1");
    await expect(page.locator(".project-stage")).toBeVisible();
    await expect(rows.nth(1).locator(".project-row__title")).toBeVisible();

    expect(errors).toEqual([]);
  });
});

test.describe("projects stacked fallback (mobile)", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("stacks complete project cards, no stage/object, no horizontal scroll", async ({ page }) => {
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/");

    const rows = page.locator(".project-row");
    const projectCount = await rows.count();
    expect(projectCount).toBeGreaterThan(1);
    await expect(page.locator(".project-stage")).toBeHidden();
    await expect(page.locator(".fly-object-layer")).toHaveCount(0);

    for (let i = 0; i < projectCount; i++) {
      const row = rows.nth(i);
      await row.scrollIntoViewIfNeeded();
      await expect(row.locator(".project-row__media")).toBeVisible();
      await expect(row.locator(".project-row__title")).toBeVisible();
      await expect(row.locator(".project-row__description")).toBeVisible();
      if ((await row.locator(".project-row__link").count()) > 0) {
        await expect(row.locator(".project-row__link").first()).toBeVisible();
      }
    }

    const firstRow = page.locator(".project-row").first();
    await expect(firstRow.locator(".project-row__title")).toHaveCSS(
      "justify-content",
      "flex-start"
    );
    const stackedAlignment = await firstRow.evaluate((row) => {
      const rect = (selector: string) => row.querySelector(selector)!.getBoundingClientRect();
      const media = rect(".project-row__media");
      const card = rect(".project-row__article");
      const number = rect(".project-row__number");
      const title = rect(".project-row__title");
      return {
        mediaCenterDelta: Math.abs((media.left + media.right) / 2 - (card.left + card.right) / 2),
        titleGap: title.left - number.right,
      };
    });
    expect(stackedAlignment.mediaCenterDelta).toBeLessThanOrEqual(1.5);
    expect(stackedAlignment.titleGap).toBeLessThanOrEqual(20);

    const overflow = await page.evaluate(() => {
      window.scrollTo(50, 0);
      const x = window.scrollX;
      window.scrollTo(0, 0);
      return {
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
        horizontalScroll: x,
      };
    });
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.innerWidth + 1);
    expect(overflow.horizontalScroll).toBe(0);

    expect(errors).toEqual([]);
  });
});

test.describe("projects reduced-motion fallback", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("renders every project inline with no sticky stage, object layer, or motion", async ({
    page,
  }) => {
    const errors = collectUnexpectedConsoleErrors(page);
    await page.goto("/");

    await expect(page.locator(".fly-object-layer")).toHaveCount(0);
    await expect(page.locator(".project-stage")).toBeHidden();
    await expect(page.locator(".project-row__media").first()).toBeVisible();

    await page.locator("#projects").scrollIntoViewIfNeeded();
    await expect(page.locator(".project-row__title").nth(1)).toBeVisible();
    await expect(page.locator(".project-row__description").nth(1)).toBeVisible();
    await expect(page.locator(".project-row").nth(1).locator(".project-row__media")).toBeVisible();

    // Still reachable after projects without any animation.
    await page.locator("#contact").scrollIntoViewIfNeeded();
    await expect(page.locator("section#contact h2")).toHaveText("Contact");
    expect(errors).toEqual([]);
  });
});

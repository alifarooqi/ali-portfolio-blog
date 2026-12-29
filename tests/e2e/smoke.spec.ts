import { expect, test, type Page } from "@playwright/test";

import mediumList from "../../lib/medium-list.json";

// Errors we accept as non-fatal:
// - `getMediumPosts` (lib/medium.ts) previously caught network failures and
//   logged to the console before falling back to a snapshot. The lib no
//   longer touches the network at runtime, so the Medium-specific pattern is
//   no longer needed.
// - Resource 404s (missing favicon / og:image assets) surface as console
//   errors in Chromium but don't affect functionality. Tracked separately.
const ACCEPTED_ERROR_PATTERNS = [
  /Failed to load resource.*404/i,
  /Refused to execute script from.*_vercel/i,
];

async function assertNoUnexpectedConsoleErrors(page: Page) {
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

test.describe("smoke", () => {
  test("home renders all sections", async ({ page }) => {
    const errors = await assertNoUnexpectedConsoleErrors(page);
    await page.goto("/");

    await expect(page.locator("section.top-section")).toBeVisible();
    await expect(page.locator("section#projects h2")).toHaveText("Projects");
    await expect(page.locator("section#about h2")).toHaveText("About");
    await expect(page.locator("section#experience h2")).toHaveText("Experience");
    await expect(page.locator("section#review h2")).toHaveText("Reviews");
    await expect(page.locator("section#contact h2")).toHaveText("Contact");

    // Experience 3D scroll timeline stays decoupled from MotionDiv + TiltCard,
    // settles flat with full opacity when scrolled past its entry range, and
    // keeps the page free of horizontal overflow.
    const timelineStage = page.locator(".experience-timeline__stage").first();
    await timelineStage.scrollIntoViewIfNeeded();
    await page.evaluate(() => {
      const stage = document.querySelector(".experience-timeline__stage");
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      window.scrollTo(0, rect.top + window.scrollY - window.innerHeight * 0.35);
    });
    await expect(timelineStage).toBeVisible();
    await expect
      .poll(() => timelineStage.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBe(1);
    const railFill = page.locator(".experience-timeline__rail-fill").first();
    await expect
      .poll(() => railFill.evaluate((el) => Number(getComputedStyle(el).opacity)))
      .toBe(1);

    // Segmented rail: one segment per row, and the playhead traverses each
    // dot-to-dot segment faster than page scroll before triggering the
    // destination dot's spring boink.
    const segmentCount = await page.locator(".experience-timeline__segment").count();
    expect(segmentCount).toBe(await page.locator(".experience-timeline__item").count());
    const segment = await page.evaluate(() => {
      const el = document.querySelector(".experience-timeline__segment");
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      return { top: rect.top + window.scrollY, height: rect.height, line: window.innerHeight * 0.6 };
    });
    expect(segment).not.toBeNull();
    if (!segment) return;

    // 72% entry is when the fill and playhead reach the bottom dot; sample
    // mid-sweep to prove the playhead actually travels at a scroll-linked
    // differential speed rather than staying pinned to the viewport.
    await page.evaluate(
      ({ top, height, line }) => window.scrollTo(0, top - line + height * 0.36),
      segment
    );
    await expect
      .poll(() =>
        page.evaluate(() => {
          const seg = document.querySelector(".experience-timeline__segment");
          const fill = seg?.querySelector(".experience-timeline__rail-fill");
          const marker = seg?.querySelector(".experience-timeline__marker");
          if (!seg || !fill || !marker) return 0;
          return new DOMMatrixReadOnly(getComputedStyle(marker).transform).f / seg.getBoundingClientRect().height;
        })
      )
      .toBeGreaterThan(0.3);

    await page.evaluate(
      ({ top, height, line }) => window.scrollTo(0, top - line + height * 0.72),
      segment
    );
    await expect
      .poll(() =>
        page
          .locator(".experience-timeline__dot--end")
          .first()
          .evaluate((el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).a)
      )
      .toBeGreaterThan(1.2);

    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    );
    expect(hasHorizontalOverflow).toBe(false);

    expect(errors, "unexpected console errors on /").toEqual([]);
  });

  test("experience border, reversed sticky reviews, and shared accent sequence", async ({
    page,
  }) => {
    const errors = await assertNoUnexpectedConsoleErrors(page);
    await page.goto("/");

    const accents = await page.evaluate(() => {
      const read = (selector: string, variable: string) =>
        [...document.querySelectorAll(selector)].map((el) =>
          getComputedStyle(el).getPropertyValue(variable).trim()
        );
      return {
        experience: read(".experience-timeline__item", "--entry-accent"),
        projects: read(".project-row", "--project-accent"),
      };
    });
    expect(accents.experience.length).toBeGreaterThan(1);
    expect(accents.projects.length).toBeGreaterThan(1);
    expect(new Set(accents.experience).size).toBe(accents.experience.length);
    expect(new Set(accents.projects).size).toBe(accents.projects.length);
    // Both sections start on the same wheel slot as the brand blue in Blogs.
    expect(accents.experience[0]).toBe(accents.projects[0]);

    const borders = await page.evaluate(() => {
      const read = (selector: string, property: "borderRightWidth" | "borderLeftWidth") => {
        const el = document.querySelector(selector);
        return el ? getComputedStyle(el)[property] : null;
      };
      return {
        experienceRight: read(".experience-section .section-header", "borderRightWidth"),
        contactRight: read("#contact .section-header", "borderRightWidth"),
        reviewLeft: read(".review-section .section-header", "borderLeftWidth"),
      };
    });
    // Experience drops its divider (the timeline rail is the guide); other
    // sections keep the standard header border.
    expect(borders.experienceRight).toBe("0px");
    expect(borders.contactRight).not.toBe("0px");
    expect(borders.reviewLeft).not.toBe("0px");

    const layout = await page.evaluate(() => {
      const section = (selector: string) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const rect = el.getBoundingClientRect();
        return {
          top: rect.top + window.scrollY,
          bottom: rect.bottom + window.scrollY,
          left: rect.left,
        };
      };
      const reviewSection = document.querySelector(".review-section .section");
      const reviewHeader = section(".review-section .section-header");
      const reviewContent = section(".review-section .section-content");
      const inner = document.querySelector(".review-section .section-header-inner");
      return {
        experience: section(".experience-section"),
        review: section(".review-section"),
        reviewFlex: reviewSection ? getComputedStyle(reviewSection).flexDirection : null,
        reviewTextAlign: document.querySelector(".review-section .section-content")
          ? getComputedStyle(document.querySelector(".review-section .section-content")!).textAlign
          : null,
        reviewHeaderLeft: reviewHeader?.left ?? null,
        reviewContentLeft: reviewContent?.left ?? null,
        reviewHeaderInnerPosition: inner ? getComputedStyle(inner).position : null,
        viewport: window.innerHeight,
      };
    });
    expect(layout.experience).not.toBeNull();
    expect(layout.review).not.toBeNull();
    if (!layout.experience || !layout.review) return;
    // Reversed reviews: heading column on the right, content column on the
    // left, right-aligned copy, same sticky header mechanism as Experience.
    expect(layout.reviewFlex).toBe("row-reverse");
    expect(layout.reviewTextAlign).toBe("right");
    expect(layout.reviewHeaderInnerPosition).toBe("sticky");
    expect(layout.reviewHeaderLeft).not.toBeNull();
    expect(layout.reviewContentLeft).not.toBeNull();
    expect(layout.reviewHeaderLeft!).toBeGreaterThan(layout.reviewContentLeft!);

    const measureCenter = (selector: string) =>
      page.evaluate((sel) => {
        const inner = document.querySelector(sel);
        if (!inner) return null;
        const rect = inner.getBoundingClientRect();
        return rect.top + rect.height / 2;
      }, selector);

    const checkSticky = async (
      section: { top: number; bottom: number },
      selector: string
    ) => {
      const firstScroll = section.top + 160;
      const secondScroll = Math.min(firstScroll + 200, section.bottom - 220);
      await page.evaluate((y) => window.scrollTo(0, y), firstScroll);
      // Let the 0.3s section-active lift transition settle before measuring.
      await page.waitForTimeout(400);
      await expect.poll(() => measureCenter(selector)).not.toBeNull();
      const firstCenter = await measureCenter(selector);
      await page.evaluate((y) => window.scrollTo(0, y), secondScroll);
      await page.waitForTimeout(400);
      const secondCenter = await measureCenter(selector);
      expect(firstCenter).not.toBeNull();
      expect(secondCenter).not.toBeNull();
      if (firstCenter === null || secondCenter === null) return;
      // Label stays near the viewport midpoint while its content column
      // scrolls (the active section lift shifts it up by 5px).
      expect(Math.abs(firstCenter - layout.viewport * 0.5)).toBeLessThan(16);
      expect(Math.abs(secondCenter - layout.viewport * 0.5)).toBeLessThan(16);
      // The header's own scroll-rise entrance can leave a few px of residual
      // translate at the first sample; a non-sticky header would move by the
      // full scroll delta.
      expect(Math.abs(secondCenter - firstCenter)).toBeLessThan(12);
    };

    await checkSticky(layout.experience, ".experience-section .section-header-inner");
    await checkSticky(layout.review, ".review-section .section-header-inner");

    expect(errors, "unexpected console errors on /").toEqual([]);
  });

  test("reviews spotlight rail tracks the active card and scrolls selection to centre", async ({
    page,
  }) => {
    const errors = await assertNoUnexpectedConsoleErrors(page);
    await page.goto("/");

    const railDots = page.locator(".reviews-rail__dot");
    const cells = page.locator(".reviews-grid__cell");
    const grid = page.locator(".reviews-grid");
    const count = await cells.count();
    expect(count).toBeGreaterThan(1);
    await expect(railDots).toHaveCount(count);
    await expect(page.locator(".reviews-rail")).toBeVisible();
    // Desktop fits every card, so reviews are pinned full-viewport slides.
    await expect(grid).toHaveClass(/reviews-grid--staged/);
    await expect(page.locator(".reviews-step")).toHaveCount(count);

    // Only the active review is visible at a time; initially that is the first.
    const initialVisibility = await page.evaluate(() => {
      const cells = [...document.querySelectorAll(".reviews-grid__cell")];
      return {
        active: cells.findIndex((cell) => cell.classList.contains("is-active")),
        visible: cells.filter((cell) => Number(getComputedStyle(cell).opacity) > 0.5).length,
      };
    });
    expect(initialVisibility).toEqual({ active: 0, visible: 1 });

    const accents = await page.evaluate(() => {
      const dots = [...document.querySelectorAll(".reviews-rail__dot")];
      const cards = [...document.querySelectorAll(".reviews-grid__cell")];
      return cards.map((cell, index) => ({
        dot: getComputedStyle(dots[index]).getPropertyValue("--review-accent").trim(),
        cell: getComputedStyle(cell).getPropertyValue("--review-accent").trim(),
      }));
    });
    for (const pair of accents) expect(pair.dot).toBe(pair.cell);
    expect(new Set(accents.map((pair) => pair.cell)).size).toBe(accents.length);

    const last = count - 1;
    const scrollStepToCenter = async (index: number) => {
      await page.evaluate((idx) => {
        const step = document.querySelectorAll(".reviews-step")[idx];
        const rect = step.getBoundingClientRect();
        window.scrollTo(
          0,
          rect.top + window.scrollY + rect.height / 2 - window.innerHeight / 2
        );
      }, index);
    };
    await scrollStepToCenter(last);
    await expect
      .poll(() =>
        page.evaluate(
          (index) =>
            document.querySelectorAll(".reviews-rail__dot")[index]?.classList.contains("is-active"),
          last
        )
      )
      .toBe(true);
    await expect
      .poll(() =>
        page.evaluate(
          (index) =>
            document.querySelectorAll(".reviews-grid__cell")[index]?.classList.contains("is-active"),
          last
        )
      )
      .toBe(true);

    // Edge slides highlight as soon as the reading line enters their step,
    // not only once their centre is close. Check the last slide near its top
    // edge and the first near its bottom edge (scrolling upward).
    const stepBounds = await page.evaluate(() =>
      [...document.querySelectorAll(".reviews-step")].map((step) => {
        const rect = step.getBoundingClientRect();
        return { top: rect.top + window.scrollY, bottom: rect.bottom + window.scrollY };
      })
    );
    await page.evaluate((bounds) => {
      const line = window.innerHeight * 0.5;
      window.scrollTo(0, bounds.top + 6 - line);
    }, stepBounds[last]);
    await expect
      .poll(() =>
        page.evaluate((index) =>
          document
            .querySelectorAll(".reviews-grid__cell")[index]
            ?.classList.contains("is-active"),
          last
        )
      )
      .toBe(true);

    await page.evaluate((bounds) => {
      const line = window.innerHeight * 0.5;
      window.scrollTo(0, bounds.bottom - 6 - line);
    }, stepBounds[0]);
    await expect
      .poll(() =>
        page.evaluate(() => ({
          active: document
            .querySelectorAll(".reviews-grid__cell")[0]
            ?.classList.contains("is-active"),
          visible: [...document.querySelectorAll(".reviews-grid__cell")].filter(
            (cell) => Number(getComputedStyle(cell).opacity) > 0.5
          ).length,
        }))
      )
      .toEqual({ active: true, visible: 1 });

    // Clicking the first reviewer scrolls that review to the reading line and
    // activates its accent rail.
    await railDots.first().click();
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const cell = document.querySelectorAll(".reviews-grid__cell")[0];
            const rect = cell.getBoundingClientRect();
            return Math.abs(rect.top + rect.height / 2 - window.innerHeight / 2);
          }),
        { timeout: 5000 }
      )
      .toBeLessThan(12);
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.querySelectorAll(".reviews-rail__dot")[0]?.classList.contains("is-active")
        )
      )
      .toBe(true);
    const activeRailOpacity = await cells
      .first()
      .evaluate((el) =>
        Number(getComputedStyle(el.querySelector(".review-card")!, "::after").opacity)
      );
    expect(activeRailOpacity).toBeGreaterThan(0.7);

    expect(errors, "unexpected console errors on /").toEqual([]);
  });

  test("reviews carousel wheel advances one slide per gesture regardless of delta", async ({
    page,
  }) => {
    const errors = await assertNoUnexpectedConsoleErrors(page);
    await page.goto("/");
    await expect(page.locator(".reviews-grid")).toHaveClass(/reviews-grid--staged/);

    const activeIndex = () =>
      page.evaluate(() => {
        const cells = [...document.querySelectorAll(".reviews-grid__cell")];
        return cells.findIndex((cell) => cell.classList.contains("is-active"));
      });
    const scrollToStepCenter = async (index: number) => {
      await page.evaluate((idx) => {
        const step = document.querySelectorAll(".reviews-step")[idx];
        const rect = step.getBoundingClientRect();
        window.scrollTo(0, rect.top + window.scrollY + rect.height / 2 - window.innerHeight / 2);
      }, index);
      await page.waitForTimeout(500);
    };

    await scrollToStepCenter(0);
    await expect.poll(activeIndex).toBe(0);
    await page.mouse.move(500, 400);

    // One huge wheel tick must advance exactly one slide (to #2, not #3).
    await page.mouse.wheel(0, 1800);
    await expect.poll(activeIndex).toBe(1);
    await page.waitForTimeout(900);
    expect(await activeIndex()).toBe(1);

    // A rapid burst of wheel events is still one gesture: #2 -> #3 only.
    await page.evaluate(() => {
      const target = document.querySelector(".reviews-grid");
      for (let i = 0; i < 4; i++) {
        target?.dispatchEvent(
          new WheelEvent("wheel", { deltaY: 320, bubbles: true, cancelable: true })
        );
      }
    });
    await expect.poll(activeIndex).toBe(2);
    await page.waitForTimeout(900);
    expect(await activeIndex()).toBe(2);

    // Even a tiny upward nudge advances exactly one slide: #3 -> #2 -> #1.
    await page.mouse.wheel(0, -8);
    await expect.poll(activeIndex).toBe(1);
    await page.waitForTimeout(900);
    expect(await activeIndex()).toBe(1);
    await page.mouse.wheel(0, -8);
    await expect.poll(activeIndex).toBe(0);
    await page.waitForTimeout(900);
    expect(await activeIndex()).toBe(0);

    // At the last slide a downward wheel leaves the carousel normally.
    await scrollToStepCenter(2);
    await expect.poll(activeIndex).toBe(2);
    const beforeLeave = await page.evaluate(() => window.scrollY);
    await page.mouse.wheel(0, 900);
    await expect
      .poll(() => page.evaluate(() => window.scrollY), { timeout: 3000 })
      .toBeGreaterThan(beforeLeave + 40);

    expect(errors, "unexpected console errors on /").toEqual([]);
  });

  test("reviews mobile hides the chapter rail and keeps accent-tinted cards", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");

    await expect(page.locator(".reviews-rail")).toBeHidden();
    // On a narrow/short viewport the tallest review can exceed the viewport,
    // so the section keeps the normal-flow single-card fallback there.
    await expect(page.locator(".reviews-grid")).not.toHaveClass(/reviews-grid--staged/);
    const info = await page.evaluate(() => {
      const cells = [...document.querySelectorAll(".reviews-grid__cell")];
      return {
        count: cells.length,
        accents: cells.map((cell) =>
          getComputedStyle(cell).getPropertyValue("--review-accent").trim()
        ),
        opacity: cells.map((cell) => Number(getComputedStyle(cell).opacity)),
        overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
        depthAnimation: getComputedStyle(cells[0]).animationName,
      };
    });
    expect(info.count).toBeGreaterThan(1);
    expect(new Set(info.accents).size).toBe(info.accents.length);
    expect(info.overflow).toBe(false);
    // Only the first review is visible on mobile too.
    expect(info.opacity[0]).toBe(1);
    expect(info.opacity.slice(1).every((value) => value === 0)).toBe(true);
    // No desktop scroll-depth animation on mobile.
    expect(info.depthAnimation).toBe("none");
  });

  test("reviews fall back to normal flow when the tallest card exceeds the viewport", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");

    const grid = page.locator(".reviews-grid");
    await expect(grid).not.toHaveClass(/reviews-grid--staged/);
    // Normal-flow mode still shows only the first review initially.
    const visibility = await page.evaluate(() => {
      const cells = [...document.querySelectorAll(".reviews-grid__cell")];
      return cells.map((cell) => Number(getComputedStyle(cell).opacity));
    });
    expect(visibility[0]).toBe(1);
    expect(visibility.slice(1).every((value) => value === 0)).toBe(true);
  });

  test("blog index lists posts and links to a post page", async ({ page }) => {
    await page.goto("/blog");

    const rows = page.locator(".blog-row");
    const firstRow = rows.first();
    const rowCount = await firstRow.count();

    // CI runs against a fresh build with an empty lib/medium-list.json
    // (`{ "posts": [] }`) — the index page should render without errors in
    // that case. The post-navigation half only runs when a row is present
    // (i.e. posts were committed).
    if (rowCount === 0) {
      await expect(page.locator("h1")).toContainText(/blog/i);
      return;
    }

    await expect(firstRow).toBeVisible();

    // Each row carries a stable accent slot (0..11) for the shared blog
    // nebula; scrolling activates rows and the detail page reuses the slot.
    const cardSlots = await rows.evaluateAll((items) =>
      items.map((item) => Number((item as HTMLElement).dataset.accentSlot))
    );
    expect(cardSlots.length).toBeGreaterThan(0);
    for (const slot of cardSlots) {
      expect(Number.isInteger(slot)).toBe(true);
      expect(slot).toBeGreaterThanOrEqual(0);
      expect(slot).toBeLessThan(12);
    }
    const firstCardSlot = String(cardSlots[0]);

    // Newest-first is a read-time guarantee (lib/medium.ts sorts on `date`),
    // not a property of the array order in medium-list.json — the refresh
    // script appends new slugs, which used to render every new post at the
    // bottom of the page (issue #126). Assert the first row is the newest
    // entry, computed independently of the snapshot's stored order.
    const newest = [...mediumList.posts].sort(
      (a, b) => Date.parse(b.date ?? "") - Date.parse(a.date ?? "")
    )[0];
    await expect(firstRow.locator(".blog-row__title")).toContainText(newest.title ?? "");

    const href = await firstRow.locator(".blog-row__article").getAttribute("href");
    expect(href).toMatch(/^\/blog\//);

    await firstRow.locator(".blog-row__article").click();
    await expect(page).toHaveURL(/\/blog\//);
    await expect(page.locator("h1.title")).toBeVisible();
    await expect(page.locator("article.medium-content")).toBeVisible();
    await expect(page.locator(".blog-post-section")).toHaveAttribute(
      "data-accent-slot",
      firstCardSlot
    );
  });

  test("blog scrollytelling stage tracks rows and the chapter rail scrolls", async ({ page }) => {
    const errors = await assertNoUnexpectedConsoleErrors(page);
    await page.goto("/blog");

    const rows = page.locator(".blog-row");
    const count = await rows.count();
    if (count < 2) return;

    await expect(page.locator(".blog-stage")).toBeVisible();
    await expect(page.locator(".blog-stage__dot")).toHaveCount(count);

    const scrollToRow = async (index: number) => {
      await page.evaluate((idx) => {
        const row = document.querySelectorAll(".blog-row")[idx] as HTMLElement | undefined;
        if (!row) return;
        const rect = row.getBoundingClientRect();
        window.scrollTo(0, rect.top + window.scrollY - (window.innerHeight - rect.height) / 2);
      }, index);
      await page.waitForTimeout(450);
    };

    await scrollToRow(1);
    await expect(page.locator(".blog-story")).toHaveAttribute("data-active-index", "1");
    await expect(rows.nth(1)).toHaveClass(/is-active/);
    await expect(page.locator(".blog-stage__dot").nth(1)).toHaveAttribute("aria-current", "true");
    await expect(page.locator(".blog-stage__image")).toHaveCount(1);
    await expect(page.locator(".blog-stage")).toHaveCSS("position", "sticky");

    const lastIndex = count - 1;
    await page.locator(".blog-stage__dot").nth(lastIndex).click();
    await expect(page.locator(".blog-story")).toHaveAttribute(
      "data-active-index",
      String(lastIndex)
    );
    await expect(rows.nth(lastIndex)).toHaveClass(/is-active/);
    await expect
      .poll(
        async () =>
          page.evaluate((index) => {
            const row = document.querySelectorAll(".blog-row")[index] as HTMLElement;
            const rect = row.getBoundingClientRect();
            return Math.abs(rect.top + rect.height / 2 - window.innerHeight / 2);
          }, lastIndex),
        { timeout: 4000 }
      )
      .toBeLessThan(140);

    expect(errors, "unexpected console errors on /blog").toEqual([]);
  });

  test("theme toggle flips the `dark` class on <html>", async ({ page }) => {
    await page.goto("/");

    // Target the Menu Toggle by its accessible name (closed state).
    await page.locator('[aria-label="Open menu"]').click();
    const themeButton = page.locator('[aria-label="Toggle dark/light theme"]');
    await expect(themeButton).toBeVisible();

    const darkBefore = await page.evaluate(() =>
      document.documentElement.classList.contains("dark")
    );

    await themeButton.click();

    await expect
      .poll(async () => page.evaluate(() => document.documentElement.classList.contains("dark")))
      .toBe(!darkBefore);
  });

  test("radial menu items are inert when closed, focusable when open", async ({ page }) => {
    await page.goto("/");

    const firstItem = page.locator(".menu-item").first();

    // Closed: items are removed from the tab order + accessibility tree.
    await expect(firstItem).toHaveJSProperty("inert", true);

    // Open the menu — inert must clear so items become keyboard-operable.
    await page.locator('[aria-label="Open menu"]').click();
    await expect(firstItem).toHaveJSProperty("inert", false);
  });

  test("section scroll-spy is visible on home, absent on /blog", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator(".section-nav")).toBeVisible();
    // One dot per rendered <section id> (the hero has id="top", each
    // Section takes its id from SectionConfig) — derived from the page so
    // adding sections doesn't require renumbering this assertion.
    const sectionCount = await page.locator("section[id]").count();
    await expect(page.locator(".section-nav-dot")).toHaveCount(sectionCount);

    await page.goto("/blog");
    await expect(page.locator(".section-nav")).toHaveCount(0);
  });

  test("clicking a section-nav dot scrolls the page", async ({ page }) => {
    // Regression guard for the Lenis-hijacks-native-scroll bug: clicking a
    // dot ran scrollToSection -> window.scrollTo, which Lenis overrode via
    // its RAF loop. The util now routes through lenis.scrollTo when active.
    await page.goto("/");
    const scrollYBefore = await page.evaluate(() => window.scrollY);
    expect(scrollYBefore).toBe(0);

    // Click the last dot (the final SectionConfig entry — Contact on this
    // branch; experience joins between About and Reviews on its branch).
    const lastDot = page.locator(".section-nav-dot").last();
    await lastDot.click();

    // Wait for either Lenis or native smooth scroll to settle, then confirm
    // the viewport actually moved. The last section is near the bottom, so
    // any real scroll will be well past zero.
    await expect
      .poll(async () => page.evaluate(() => window.scrollY), { timeout: 5000 })
      .toBeGreaterThan(200);
  });

  test("unknown route shows the 404 page", async ({ page }) => {
    await page.goto("/no-such-page", { waitUntil: "domcontentloaded" });
    await expect(page.locator("h1")).toHaveText("404 - Page Not Found");
  });
});

test.describe("blog stacked grid (<1024px)", () => {
  test.use({ viewport: { width: 900, height: 900 } });

  test("caps width, uses two old-style columns and whole-card links", async ({ page }) => {
    await page.goto("/blog");

    const rows = page.locator(".blog-row");
    if ((await rows.count()) === 0) return;

    await expect(page.locator(".blog-stage")).toBeHidden();

    const columnCount = await page
      .locator(".blog-list")
      .evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
    expect(columnCount).toBe(2);

    const sectionWidth = await page
      .locator(".blog-section")
      .evaluate((el) => el.getBoundingClientRect().width);
    expect(sectionWidth).toBeLessThanOrEqual(897); // 56rem max-width below 1024px

    const firstCard = page.locator(".blog-row__article").first();
    await expect(firstCard).toHaveAttribute("href", /^\/blog\//);
    // Whole card is a single link — no nested controls or Read Article CTA.
    await expect(firstCard.locator("a, button")).toHaveCount(0);
    await expect(page.locator(".blog-row__link")).toHaveCount(0);

    // Old card hover lift/scale is restored on <1024px hover-capable pointers.
    await firstCard.hover();
    await expect
      .poll(() => firstCard.evaluate((el) => getComputedStyle(el).transform))
      .not.toBe("none");
  });
});

test.describe("prefers-reduced-motion", () => {
  // Playwright 1.61 exposes `reducedMotion` through the context options bag
  // rather than as a top-level `use` key.
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("disables scroll animations without blocking navigation", async ({ page }) => {
    await page.goto("/");

    // The scroll-effect rules are gated behind a no-preference media query, so
    // section headers and Experience timeline hosts carry no animation at all.
    const animations = await page.evaluate(() => {
      const selectors = [
        ".section-header",
        ".experience-timeline__rail-fill",
        ".experience-timeline__marker",
        ".experience-timeline__stage",
        ".experience-timeline__dot",
        ".reviews-grid__cell",
      ];
      return selectors.map((selector) => {
        const el = document.querySelector(selector);
        return el ? getComputedStyle(el).animationName : null;
      });
    });
    for (const animationName of animations) {
      expect([null, "none"]).toContain(animationName);
    }

    // The progress rail stays hidden under reduced motion so only the static
    // ::before rail renders.
    const railFillOpacity = await page
      .locator(".experience-timeline__rail-fill")
      .first()
      .evaluate((el) => getComputedStyle(el).opacity);
    expect(railFillOpacity).toBe("0");

    // Navigation still works.
    await page.locator('.intro__actions a[href="/blog"]').click();
    await expect(page).toHaveURL(/\/blog$/);
    await expect(page.locator("h1")).toContainText(/blog/i);
  });
});

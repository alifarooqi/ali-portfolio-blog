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

    expect(errors, "unexpected console errors on /").toEqual([]);
  });

  test("blog index lists posts and links to a post page", async ({ page }) => {
    await page.goto("/blog");

    const firstCard = page.locator("a.blog-card").first();
    const cardCount = await firstCard.count();

    // CI runs against a fresh build with an empty lib/medium-list.json
    // (`{ "posts": [] }`) — the index page should render without errors in
    // that case. The post-navigation half only runs when a card is present
    // (i.e. posts were committed).
    if (cardCount === 0) {
      await expect(page.locator("h1")).toContainText(/blog/i);
      return;
    }

    await expect(firstCard).toBeVisible();

    // Newest-first is a read-time guarantee (lib/medium.ts sorts on `date`),
    // not a property of the array order in medium-list.json — the refresh
    // script appends new slugs, which used to render every new post at the
    // bottom of the page (issue #126). Assert the first card is the newest
    // entry, computed independently of the snapshot's stored order.
    const newest = [...mediumList.posts].sort(
      (a, b) => Date.parse(b.date ?? "") - Date.parse(a.date ?? "")
    )[0];
    await expect(firstCard.locator("h2")).toHaveText(newest.title);

    const href = await firstCard.getAttribute("href");
    expect(href).toMatch(/^\/blog\//);

    await firstCard.click();
    await expect(page).toHaveURL(/\/blog\//);
    await expect(page.locator("h1.title")).toBeVisible();
    await expect(page.locator("article.medium-content")).toBeVisible();
  });

  test("theme toggle flips the `dark` class on <html>", async ({ page }) => {
    await page.goto("/");

    // Target the Menu Toggle by its accessible name (closed state).
    await page.locator('[aria-label="Open menu"]').click();
    const themeButton = page.locator('[aria-label="Toggle dark/light theme"]');
    await expect(themeButton).toBeVisible();

    const darkBefore = await page.evaluate(() =>
      document.documentElement.classList.contains("dark"),
    );

    await themeButton.click();

    await expect
      .poll(async () =>
        page.evaluate(() => document.documentElement.classList.contains("dark")),
      )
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

test.describe("page transition", () => {
  test("covers an internal navigation and then settles", async ({ page }) => {
    const errors = await assertNoUnexpectedConsoleErrors(page);
    await page.goto("/");

    const cover = page.locator('[data-testid="page-transition"]');
    // Rendered on the server in its idle state: it must never mask the first
    // paint (that would cost LCP for no benefit).
    await expect(cover).toHaveClass(/page-transition--idle/);
    await expect(cover).toHaveCSS("visibility", "hidden");
    // Navigation is only masked visually — the cover must not eat clicks.
    await expect(cover).toHaveCSS("pointer-events", "none");

    // Arm the observer before clicking: the covering phase is only ~280ms.
    const sawCover = page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="page-transition"]')
          ?.className.includes("--covering") ?? false,
      undefined,
      { timeout: 5000 }
    );

    await page.locator('.intro__actions a[href="/blog"]').click();

    await sawCover;
    await expect(page).toHaveURL(/\/blog$/);

    // Regression guard: the cover must always return to idle. A stranded
    // overlay would leave the site looking broken.
    await expect(cover).toHaveClass(/page-transition--idle/, { timeout: 5000 });
    await expect(cover).toHaveCSS("visibility", "hidden");

    expect(errors, "unexpected console errors during the transition").toEqual([]);
  });

  test("external and hash links are left alone", async ({ page }) => {
    await page.goto("/");

    const cover = page.locator('[data-testid="page-transition"]');

    // A hash anchor is an in-page scroll, not a route change.
    await page.evaluate(() => {
      const link = document.createElement("a");
      link.href = "#projects";
      link.textContent = "jump";
      document.body.appendChild(link);
      link.click();
    });

    await expect(cover).toHaveClass(/page-transition--idle/);

    // The hash navigation appends a fragment but stays on the same document.
    expect(new URL(page.url()).pathname).toBe("/");
  });

  test("history back is covered too", async ({ page }) => {
    await page.goto("/");
    await page.locator('.intro__actions a[href="/blog"]').click();
    await expect(page).toHaveURL(/\/blog$/);

    const cover = page.locator('[data-testid="page-transition"]');
    // Wait out the click-initiated cover before pressing Back.
    await expect(cover).toHaveClass(/page-transition--idle/, { timeout: 5000 });

    // `popstate` goes straight to `holding` — there is no covering phase.
    const sawCover = page.waitForFunction(
      () =>
        document
          .querySelector('[data-testid="page-transition"]')
          ?.className.includes("--holding") ?? false,
      undefined,
      { timeout: 5000 }
    );

    await page.goBack();

    await sawCover;
    expect(new URL(page.url()).pathname).toBe("/");
    await expect(cover).toHaveClass(/page-transition--idle/, { timeout: 5000 });
  });
});

test.describe("prefers-reduced-motion", () => {
  // Playwright 1.61 exposes `reducedMotion` through the context options bag
  // rather than as a top-level `use` key.
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("disables the cover overlay and scroll animations", async ({ page }) => {
    await page.goto("/");

    const cover = page.locator('[data-testid="page-transition"]');
    // Reduced motion unmounts the machine entirely, so there is no overlay in
    // the DOM at all — not merely a hidden one.
    await expect(cover).toHaveCount(0);

    // The scroll-effect rules are gated behind a no-preference media query, so
    // section headers must carry no animation at all.
    const animationName = await page.evaluate(() => {
      const header = document.querySelector(".section-header");
      return header ? getComputedStyle(header).animationName : null;
    });
    expect([null, "none"]).toContain(animationName);

    // Navigation still works — it just isn't masked.
    await page.locator('.intro__actions a[href="/blog"]').click();
    await expect(page).toHaveURL(/\/blog$/);
    await expect(cover).toHaveCount(0);
  });
});

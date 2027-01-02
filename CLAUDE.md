# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A Next.js App Router portfolio + blog starter (single-page scroll of animated sections; `/blog` renders posts pulled from a Medium RSS feed). Fork-friendly template — site identity lives in `app/config/CommonConfig.ts`. Designed for Vercel deploy, but any Next.js-compatible host works.

## Commands

- `npm run dev` — start the Next.js dev server
- `npm run build` — production build
- `npm start` — serve the production build
- `npm run lint` — `eslint .` (flat config in `eslint.config.mjs`)
- `npm run typecheck` — `tsc --noEmit`
- `npm run test` — Vitest unit tests (run once)
- `npm run test:watch` — Vitest in watch mode
- `npm run test:e2e` — Playwright smoke suite (builds + starts prod server on :3000). First run needs `npx playwright install chromium`.
- `npm run fix` — `eslint . --fix` then `prettier --write .`

Package manager is **npm** (`package-lock.json`). The README mentions pnpm but the lockfile is npm.

CI (`.github/workflows/ci.yml`) runs `lint` → `typecheck` → `build` → `unit-tests` → `e2e-tests` → `guard-personal-data` on every PR and on pushes to `main`. Do not merge with red CI.

## Architecture

### Config-driven home page

Homepage content is centralized, not scattered across components:

- `app/config/CommonConfig.ts` — name, taglines, signature SVG path, email, social links, and every SEO/OG/JSON-LD field.
- `app/config/SectionConfig.ts` — registry of sections (`key`, `name`, `headerIconKey`). Drives both the `Section` header and the `Menu` items.
- Per-section data files (`app/config/AboutConfig.ts`, `ExperienceConfig.ts`, `ReviewsConfig.ts`, `ProjectsConfig.tsx`) hold the actual section content.

> [!NOTE]
> To add a new project to the portfolio, use the `add-project` skill.

> [!NOTE]
> To add a new homepage section, use the `homepage-sections` skill.

### Sections and navigation

`app/components/Section/Section.tsx` is a `forwardRef` client component that gives each section its `id` (from `sectionConfig.key`), tracks in-view state to toggle a `section-active` class (scroll-spy), and staggers child entrance animations via `motion`.

`app/components/Menu/Menu.tsx` is the circular/radial nav. It builds items from `SectionConfig` plus page links (`/`, `/blog`) and a dark-mode toggle. **Section-scroll links render only on the home route** (`pathname === "/"`); elsewhere only page links + theme toggle show.

### Projects scrollytelling + WebGL scene

The home page pairs a real-time Three.js neural core with a `ShaderBackground` neural nebula and a sticky-figure Projects layout. No video or image-sequence assets:

- `app/components/scene/` — `scenePalette.ts` is the shared light/dark palette for both WebGL layers (`a/b/c/d`, stars, `networkTint`, object colors) plus runtime project-accent generation (`projectAccentHex(theme, index, count)` spreads evenly spaced OKLCH hues for the current project count; `ACCENT_MAX_CYCLE = 12` loops long lists); `sceneState.ts` is a tiny mutable bridge (`sceneVisual` screen position/strength/accent + active project index + project count + a separate `ambientAccentSlot` for non-home/blog routes); `flyPath.ts` is pure, unit-tested trajectory math (`computeFlight`: hero → travel → project dock → exit → gone, with optional `projectScale` carried through travel/exit); `FlyingObjectLayer.tsx` dynamically imports `three` after idle and only mounts on `(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)` (home page only, `z-index: 30`, `aria-hidden`, `pointer-events: none`). It builds a faceted core, icosahedral synapse cage (Points nodes + LineSegments links with travelling pulses) and two TorusGeometry signal arcs with tip octahedra; active-project accents color the core rim, nodes/edges, arcs, tips and halo. It reads the zero-size `[data-fly-anchor="hero"]` (TopSection) and `[data-fly-anchor="projects"]` (top-left corner inside the fixed layer itself) anchors, parks the core just inside that corner (upper reading half) and scales it to fit the left gutter beside the stage, and writes its screen position/accent into `sceneState`; `ShaderBackground` consumes `sceneVisual` (`uObject`/`uObjectStrength`/`uObjectAccent`) to tint the nebula bloom and neural constellation with the active project's accent. Idle rotation sleeps after 3.5s without pointer/scroll input and GPU draws are skipped once settled.
- `app/components/sections/ProjectSection/` — content-first sticky stage + normal-scroll project rows. Base CSS is the stacked-card layout (mobile/tablet/reduced-motion/no-JS); the desktop scrollytelling layout is gated behind `@media (min-width: 1024px) and (prefers-reduced-motion: no-preference)`, mirroring the scene gate above. Rows are contiguous, content-sized (~62svh, **not** per-project pinning); the active row is the nearest row centre to the viewport reading line via IntersectionObserver (`-45% 0px -45% 0px`, no scroll listener). Observer updates pause for 1s while a chapter-rail click's Lenis scroll travels, then re-measure from layout. Chapter-rail buttons use `scrollToElementCentered` from `lib/scrollToSection.ts` (shared with `scrollToSection`). Cover frames follow each project's optional `coverAspectRatio` (`--project-cover-ratio`, default 4 / 3) so portrait covers are not cropped; the stage top offset + viewport-height cap keep the chapter rail above the fold at 1280×720. There is no wheel/touch/keyboard interception — never add per-project pinning or global key handlers here.
- `html`/`body` carry `overflow-x: clip` in `app/global.css` because off-axis entrance transforms (slideIn presets, marquee tracks) would otherwise widen the mobile layout viewport; `clip` (not `hidden`) preserves the sticky stage.

### Icons

`app/components/icons/Icons.tsx` is a single registry mapping an `IconKey` string to a component, used everywhere via `getIcon(key)`. It mixes MUI icons and custom SVG components.

> [!NOTE]
> To convert custom SVGs and add new icons, use the `svg-icon` skill.

### Blog = content-addressed Medium snapshot, not local MDX

Blog posts are **not** local MDX. The runtime reads from two committed sources, both in `lib/`:

- `lib/medium-list.json` — index used by `/blog`. Each entry: `slug`, `hash`, `title`, `subtitle`, `image`, `date`, `link`. `hash` is SHA-256 of the post's `content:encoded` and is internal storage only.
- `lib/posts-data/<slug>.json` — full per-post content (`title`, `link`, `slug`, `date`, `content`, `subtitle`, `image`) used by `/blog/[slug]`.

`lib/medium.ts` does no network I/O: it statically imports the list and reads per-post files from disk at runtime. All blog routes are pure build-time SSG — no ISR anywhere (the former `revalidate = 43200` was vestigial: data is baked per-deployment, and its cold-re-render path caused the GoogleBot/unfurl 500s of issue #2). Deployments are the cache boundary; the only runtime cache is the OG route's CDN `cache-control` (TTL in `lib/revalidate.ts`).

The `medium-feed-refresh` skill (and its `.github/workflows/refresh-medium-feed.yml` runner) merges live RSS items into the snapshot: per-post files are only rewritten when the SHA-256 of `content:encoded` changes; new slugs are added and the list is written newest-first by `date`; items in the snapshot whose slug is **not** in the live feed are kept (history is never pruned — solves Medium's ~10-item RSS cap from dropping older posts). `getMediumPosts()` sorts newest-first at read time, so `/blog` ordering never depends on the array order in the file. To add a post older than the live RSS window, backfill its per-post file and add a list entry by hand.

`app/blog/[slug]/page.tsx` renders each post's HTML via `dangerouslySetInnerHTML`, sanitized first through `lib/sanitize.ts` (`sanitizeMediumHtml`) — a 17-tag allowlist backed by `isomorphic-dompurify`. The sanitizer also runs in `lib/sanitize.test.ts`; extend those tests when changing the allowlist.

Blog routes drive the existing `ShaderBackground` nebula through `sceneState`'s ambient slot instead of mounting a second floating object. `/blog` uses `app/blog/BlogList.tsx`: below 1024px it is the centered old-style grid (max-width 56rem, 1 col, 2 cols from 768px) of whole-card links with no CTA; at ≥1024px with motion allowed it is a Projects-style scrollytelling list (vertically centred sticky cover stage + normal-scroll rows; no per-post pinning or wheel interception). Each desktop row is a single full-row link with a small faded cover thumbnail on the left; the active thumbnail fades out while the cover FLIPs from its slot into the main stage (Motion transform/opacity, 450ms strong ease-in-out), and the active row gets an accent-tinted surface + border + glow + left rail. The active row is the nearest row centre to the reading line via `IntersectionObserver` (`-45% 0px -45% 0px`); chapter-rail buttons use `scrollToElementCentered`. Each post's deterministic hue (`postAccentSlot` in `app/blog/blogAccent.ts`, FNV-1a of the slug) drives the `--post-accent` CSS accents and the ambient shader slot, so the nebula hue follows the scroll like Projects. `/blog/[slug]` uses `app/blog/BlogNebulaAccent.tsx` to start on the post's slot and cycle the 12-slot OKLCH wheel every 9s. `ShaderBackground` eases toward the slot accent and applies a low-amplitude `uAmbient` nebula tint (light `0.11`, dark `0.24`); with `prefers-reduced-motion` it holds a static hue and repaints once via `subscribeAmbientAccent` when the slot changes. Cleanup resets the slot to `null` on navigation, so home's object layer is unaffected.

### Theming (dark mode)

Dark mode is class-based via a `.dark` class on `<html>`. `app/ThemeInitializerScript.tsx` runs `beforeInteractive` to set the class from `localStorage` / `prefers-color-scheme` (prevents flash of wrong theme). The Menu toggle flips it and persists to `localStorage`. Colors are CSS custom properties in `app/global.css` (`:root` and `.dark` blocks).

### Motion

- **Scroll effects** — `app/components/animaiton/scroll-effects.scss`, imported once from `layout.tsx`. Uses native CSS scroll timelines (`animation-timeline: view()` / `scroll()`), so it runs off the main thread and needs no JS. Every rule sits inside **both** `@media (prefers-reduced-motion: no-preference)` and `@supports (animation-timeline: view())`; content is authored at its final state, so a browser failing either gate renders a complete, static page with no flash and no layout shift. Only `opacity`/`transform` are animated. Targets: `.section-header`, the hero wrappers, `.blog-row` (stacked blog cards; disabled in the desktop scrolly tier), and `.blog-post-section`'s `.title` / `.about-writer` (that last class exists purely as the animation hook — don't remove it).
- **Page entrance** — `app/template.tsx` (server component) always renders `.page-entrance` and `template.scss` plays the 0.3s fade via CSS, gated to `(pointer: fine) and (prefers-reduced-motion: no-preference)`. Next remounts templates per navigation so the animation replays; no fill mode keeps final `transform: none` so fixed descendants keep the viewport. Do **not** reintroduce a client-only conditional wrapper: swapping the wrapper in after hydration detached every section in `<main>` (and the CI mobile test caught it).

### Styling

Tailwind v4 (alpha) is configured via `@import "tailwindcss"` in `app/global.css` plus `@tailwindcss/postcss`; the dark variant is declared with `@custom-variant dark (&:where(.dark, .dark *))`. SCSS is also used — most components ship a co-located `.scss` file imported next to the component. Tailwind utilities and component-scoped SCSS coexist; follow whichever pattern the file you're editing already uses.

**Design is mobile-first.** New and modified SCSS must target small screens in the base rules and layer larger-viewport behavior on top via `min-width` media queries (never `max-width` overrides that walk backwards from desktop). Use `clamp()` for fluid type/spacing where it removes the need for per-breakpoint overrides. Verify at ≥320px, ~430px, ~768px, and ~1024px before considering a layout done.

### SEO / metadata

`app/layout.tsx` owns the root `Metadata` (incl. JSON-LD `Person` schema, OG/Twitter images). `app/blog/[slug]/page.tsx` uses `generateMetadata` and emits `BlogPosting` JSON-LD per post. `app/og/route.tsx` generates dynamic OG images. `app/sitemap.ts` exports `baseUrl`, which resolves `NEXT_PUBLIC_SITE_URL` → `NEXT_PUBLIC_VERCEL_URL` → `VERCEL_URL` → `CommonConfig.siteUrlFallback` (last-resort placeholder) — reuse it for any absolute URLs.

### Testing

Two layers, sized for a portfolio (no broad component / snapshot coverage):

- **Unit (Vitest)** — `*.test.ts` co-located with the code. Covers pure logic only: `formatDate` (`app/blog/utils.test.ts`), the Medium sanitizer (`lib/sanitize.test.ts`), the Medium runtime (`lib/medium.test.ts`, which mocks the static `medium-list.json` import and the `fs/promises.readFile` calls — that's how the index/per-post file split is testable without touching disk), the signature geometry helpers (`lib/signature.test.ts`), and the fly-object scroll math + scene palette helpers (`app/components/scene/flyPath.test.ts`). Uses `vi.useFakeTimers` + `process.env.TZ="UTC"` for stable date tests.
- **E2e (Playwright)** — `tests/e2e/smoke.spec.ts` + `tests/e2e/projects-scroll-story.spec.ts`. Runs against `next build && next start` on `:3000` (matches what Vercel ships). Smoke flows: home sections render, `/blog` → first post, theme toggle flips `dark` on `<html>`, `/no-such-page` → 404, and reduced motion disables the scroll effects without blocking navigation. Projects flows: active row syncs the sticky stage and chapter dots, rail clicks scroll the chosen row to centre, a fast wheel fling passes the whole section (no scroll trap), the flying object layer follows hero → project → gone and unmounts off-home, WebGL-unavailable fallback, mobile stacked layout with no horizontal scroll, and the reduced-motion stacked fallback. The webServer config boots the prod server automatically; `reuseExistingServer: true` locally so a stray `next start` doesn't trip it. `test.use` for reduced motion goes through `contextOptions` — Playwright 1.61 doesn't expose `reducedMotion` as a top-level key.
- The runtime (`lib/medium.ts`) does no network I/O — it reads `lib/medium-list.json` (static import) and `lib/posts-data/<slug>.json` (fs.readFile). E2e's no-unexpected-console-errors check accepts only asset 404s and `_vercel` script refusals; anything else fails the test.
- E2E's blog-index test handles the empty-snapshot case (`lib/medium-list.json` has `posts: []`) by asserting the index page renders without errors and skipping the post-navigation half. With any posts committed, the full flow is exercised.

### Imports

TypeScript path alias `@/*` -> `./*`. Both `@/...` and relative imports appear in the codebase; prefer `@/` for cross-`app` references.

## Notes / gotchas

- The folder `app/components/animaiton/` is **intentionally misspelled** (not "animation") — imports throughout the code use this spelling; don't rename it piecemeal or they'll break.
- `next` and `eslint-config-next` are pinned to `16.2.10` (exact) in `package.json`; `react` / `react-dom` are `^19.0.0`. The lockfile is the reproducible pin — prefer `npm ci` (an `npm install` rewrites lockfile entries on caret ranges).
- Fonts: Varela Round (single 400 weight) loaded via `next/font/google` and exposed as the CSS variable `--font-varela-round`; Bricolage Grotesque (`--font-bricolage`) is the variable display face used by the hero name and project titles.
- `three` is a runtime dependency but must stay lazily loaded: `FlyingObjectLayer` uses `await import("three")` behind the desktop/fine-pointer/no-reduced-motion gate; never import it at module scope from layout/route files or it enters the initial home/blog bundle. Scene CSS gate and scene JS gate (min-width 1024 + no-preference) must stay in sync, as must the two `data-fly-anchor` elements (hero anchor in TopSection, projects corner anchor inside `FlyingObjectLayer`).
- `ShaderBackground` is a raw WebGL2 fragment shader (no Three.js, no planet raytracing): nebula FBM + starfield + `neuralField()` knowledge-graph constellation (hub/instance nodes, segmented hub rings, label skeletons, solid pulsed links, dashed assoc links). It reads `sceneVisual`; when no object layer is mounted (`strength < 0.001`) it falls back to the theme's resting accent so reduced-motion / touch / non-home pages stay on-palette. Keep `neuralField()` loops bounded (3×3 cells + guarded right/up links) — it runs on every route at DPR ≤ 2.
- Vendored third-party agent skills live under `.agents/skills/` (Emil Kowalski's selected skills + Taste Skill) and `.opencode/` (Impeccable skill + `/impeccable` command, engine scripts). `eslint.config.mjs` ignores both trees (their scripts are not app code); `skills-lock.json` pins the `.agents/skills` installs. README has the credits/thanks section — update it if the skill set changes.
- `Menu`'s `(max-width: 768px)` flag uses `useSyncExternalStore` with a `false` server snapshot (same shape as `useIsDarkMode`/`useIsMuted`). Don't initialize it synchronously from `window.matchMedia` during render — that hydrates a different layout at ≤768px.

## Visual & asset work

- When asked to transform an image, deliver the transformed image, not a code reimplementation. A CSS/SVG/Canvas/WebGL rebuild is a different deliverable and needs explicit approval.
- Load the relevant skill before starting. For generating or editing images, logos, OG art, or avatars, load `agy-image` (when installed) and use it for the raster edit. For UI/design work, load `impeccable`, `frontend-design`, or `design-taste-frontend`; for pre-PR review, use `code-review`. Do not call generic image tools or default to code when a design skill applies.
- If a required tool or model fails (invalid key, unavailable model, blocked API), stop and report it. Never silently swap the deliverable — image → code, design → implementation, real asset → placeholder — without asking.
- Do not add routes, demos, components, dependencies, or test harnesses the user did not ask for. When scope is ambiguous, ask before implementing.
- Only commit, push, or open a PR when the user asks for it or has approved the result. For visual work, show a rendered draft (plus small-size and dark/light variants) before asking for approval.
- Passing tests, lint, and typecheck are not design approval. Compare the rendered result side by side with the reference and report what was visually checked. For raster assets, inspect the actual output file.
- In the final summary, state clearly what was delivered and what remains unverified. Do not call a task complete when the primary deliverable was not produced.

## Workflow

- To validate local code and create a GitHub Pull Request, use the `create-pr` skill.

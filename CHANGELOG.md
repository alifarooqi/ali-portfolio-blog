# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) once it leaves `0.x`.

## [Unreleased]

### Added

- Runtime-generated project accents: instead of a fixed accent array, `projectAccentHex` spreads a distinct OKLCH hue around the wheel for the current project count (looping after `ACCENT_MAX_CYCLE = 12`), so the neural core, synapse cage, arcs and nebula constellation keep changing colour through any number of projects.
- Blog index refresh: below 1024px it returns to the centred old-style grid (max-width 896px, 1 column, 2 columns from 768px) of whole-card links — the Read Article buttons are gone and each full card/row is clickable, with the old hover lift + scale restored on cards below 1024px (hover-capable, motion-safe pointers only). On desktop ≥1024px the scrollytelling list shows small faded cover thumbnails beside inactive rows; the active row's cover FLIPs (450ms strong ease-in-out) into the vertically centred sticky stage, its thumbnail fades back in when it becomes inactive, and the active row gets an accent-tinted surface, border, glow and rail on top of the per-post ambient nebula hue.
- Blog index redesigned as a Projects-style scrollytelling list: desktop gets a sticky cover stage (cover, count, title, date, chapter rail) beside normal-scroll post rows with a reading-line `IntersectionObserver`; mobile/tablet/reduced-motion get complete stacked frosted cards. Each post's deterministic hue (`postAccentSlot`, FNV-1a of its slug) drives the active rail/dot/stage glow and the full-bleed `ShaderBackground` ambient nebula slot as you scroll; `/blog/[slug]` opens on the same post hue and slowly cycles the 12-slot OKLCH wheel every 9s. Light mode uses a lower tint strength than dark; `prefers-reduced-motion` holds a static hue with no timer.
- Real-time WebGL neural scene on the home page: a lazily loaded Three.js neural core (faceted synapse polyhedron, icosahedral cage of glowing nodes and pulsed links, two broken signal arcs) travels from the hero to the Projects stage, shifting accent and pose per active project. `ShaderBackground` was rebuilt from a raytraced gas giant/ring into a nebula + twinkling starfield + sparse graph/ontology constellation (concept hubs with dashed rings and label skeletons, solid pulsed instance links, dashed associative hub links) that picks up the active accent and lights up near the core. Gated to fine-pointer ≥1024px with no reduced-motion preference; idle animation sleeps after 3.5s and skips GPU draws once settled. No video or frame-sequence assets.
- Vendored open-source design/engineering agent skills, pinned in `skills-lock.json` and credited in README: Impeccable (Paul Bakaus, Apache-2.0) under `.opencode/`; Emil Kowalski's `emil-design-eng`, `animate`, `review-animations`, `animation-performance`, `fix-layout-shift`, `interrupt-ui`, `learn-taste` (MIT); Taste Skill `design-taste-frontend` + `taste-copywriting` (MIT). Third-party skill scripts are excluded from ESLint.
- Projects scrollytelling layout: sticky visual stage + normal-scroll project rows on desktop (active row = reading line via `IntersectionObserver`), with an accessible chapter rail that scrolls the chosen row to centre via the shared Lenis-aware helper. Mobile, tablet, reduced-motion, no-JS and no-WebGL visitors get complete stacked project cards.
- Hero CTAs: "Blogs" (links to `/blog`) and "Projects" (smooth-scrolls to the projects section), each with a leading icon, using the new shared `Button` component.
- Personal-data guard in CI: a new `guard-personal-data` job greps every PR diff for the patterns stored in the `PERSONAL_DATA_PATTERNS` repo variable and fails the build if any leak. The patterns are intentionally not inlined in the workflow file so the file stays safe to view publicly.
- `reactStrictMode: true` in `next.config.mjs`.

### Changed

- Hero and About-the-Writer avatar refreshed with a studio-formal portrait and a matching rounded-bottom avatar (`public/images/hero/hero-option-02.webp` and `hero-option-02-avatar.webp`); the previous casual hero cutout and avatar were removed.
- Projects layout fits real portrait covers and short laptop viewports: the sticky stage and mobile/tablet cards follow each project's optional `coverAspectRatio` (`--project-cover-ratio`, default `4 / 3`) instead of cropping to fixed 16/10, 16/9 and 4/3 frames; the flying neural core now parks in the top-left corner beside the stage (in the upper reading half), scaled to clear the cover stage; and the stage top offset / viewport-height cap keep the chapter rail above the fold at 1280×720.
- `scrollToSection` now delegates to a shared `scrollToElementCentered` helper (used by the Projects chapter rail too); reduced-motion users get instant scrolling instead of smooth.
- `three` added as a runtime dependency, imported dynamically only by the desktop-only home scene layer so it stays out of the initial home/blog bundle; `ShaderBackground` consumes a tiny shared scene state (`app/components/scene/sceneState.ts`) for object position + accent.
- All labeled CTAs now render through one shared `app/components/Button` component: the hero actions, project "See source" links, Contact "Email me", and the blog post's Medium link. It owns surface variants, type scale, icon spacing, hover lift, sound, focus ring, and internal/external link behavior; icon-only controls keep `CircleButton`, while pagination dots and carousel arrows remain specialized control primitives.
- `CommonConfig` is now the single source of truth for site identity — `app/layout.tsx`, `app/og/route.tsx`, `app/sitemap.ts`, `app/blog/[slug]/page.tsx`, `app/components/AboutWriter.tsx`, `app/components/sections/TopSection/TopSection.tsx`, and `app/components/sections/ContactSection/ContactSection.tsx` all read from it instead of carrying duplicate strings.
- `lib/medium.ts` no longer falls back to a hardcoded username; `MEDIUM_USERNAME` defaults to `undefined`, which the empty-string guard in `getMediumPosts` already handles. No fallback default in code — never silently serve someone else's snapshot.
- `.agents/skills/medium-feed-refresh/scripts/refresh-feed.mjs` now strips a leading `@` from `MEDIUM_USERNAME` so handles pasted from profile URLs work.
- Project data moved to `app/config/ProjectsConfig.tsx` to match the pattern of `ExperienceConfig` / `ReviewsConfig` / `AboutConfig`.
- Personal content scrubbed to placeholders: `ProjectsConfig.tsx`, `ReviewsConfig.ts`, `ExperienceConfig.ts`, `AboutConfig.ts`, `lib/medium-feed.json`.
- Personal image assets removed; `public/images/avatar-placeholder.webp` is a copy of `bg01.webp` — replace with your own portrait.
- `public/site.webmanifest` updated to placeholders; edit it directly to match `CommonConfig.name` / `shortName`.
- `package.json` gains `name`, `description`, `keywords`, `license`, `repository`, `bugs`, `homepage`, `author`.
- `refresh-medium-feed.yml` cadence: weekly (Mon 09:00 UTC) → daily (09:00 UTC). The merge-on-hash refresh is idempotent — a run with no Medium changes writes nothing and the bot's commit step skips — so the tighter cadence costs a ~30s Actions run and lands a freshly published Medium post within ~24h without manual dispatch.
- Blog cards on `/blog` now show cover art uncropped (`object-fit: contain`) inside a dark, brand-tinted media matte instead of cropping it to the frame with `object-fit: cover`. The matte is a constant dark neutral (`--media-matte`) in both themes so the artwork is the only element carrying colour; the frame grows to 2:1 at `md` to match the common Medium cover ratio, and the existing `opacity-80` → `opacity-100` hover reveal is unchanged.
- Light-mode shader palette muted (softer blue, muted teal, star intensity 0.22 → 0.14, higher ambient floor) and covered by a readability veil; dark mode kept its palette and gained a corner vignette so the fixed nav rails sit on a stable backdrop.
- Section panels, blog cards, blog post surface, project cards and the project inspect panel now share one hairline + layered-shadow surface language. The duplicated card treatment was extracted into a shared `.glass-card` utility with a lit top edge and hover lift.
- Typography polish: `text-wrap: balance` on headings, tighter tracking, antialiased body text, tinted text selection, and a short gradient rule before the hero kicker.
- Added `@media (prefers-contrast: more)` overrides for secondary ink and hairlines.
- OG social card recoloured to the new dark-theme palette.

### Fixed

- Tall sections now reveal correctly: entrance triggers use a viewport-relative `useInView` margin instead of `amount: 0.2`, which depended on 20% of the element's own height being visible and could never fire for a section taller than five viewports (e.g. a Projects list with nine projects stayed at `opacity: 0` even though its HTML was present).
- Stacked project cards now keep their cover centred and their header left-aligned: the mobile `h3` centring rule no longer overrides project titles, the number/title gap is tightened, and the year sits directly under the title block instead of floating away from it.
- Project-row icon chips are optically centred again: the section `h3`/`h4` icon margin now applies only to a headline's direct leading `svg`, so the icon nested inside `.project-row__icon` no longer carries an unwanted right margin.
- Projects chapter rail scales to long project lists: chapter buttons share the available rail width and the "Scroll to explore" hint stays on one line instead of wrapping vertically (e.g. 9 projects on the downstream portfolio).
- Page-level entrance animation (`app/template.tsx`) is now a server-rendered `.page-entrance` wrapper with a CSS keyframe animation gated to `(pointer: fine) and (prefers-reduced-motion: no-preference)`, instead of a client-only conditional `motion.div`. The old wrapper only appeared after hydration, replacing every section in `<main>` on load (detaching DOM nodes mid-interaction and restarting the fade). The permanent wrapper matches SSR/client markup, removes the flash, and keeps the same touch/reduced-motion static path.
- Mobile Menu breakpoint is now read through `useSyncExternalStore` with a `false` server snapshot (like the theme/mute hooks), removing the hydration mismatch at ≤768px where the client's first render used the real viewport width while the server assumed desktop.
- Horizontal page overflow on mobile/tablet: off-axis entrance transforms (slide-in presets, marquee tracks) widened the layout viewport. `html`/`body` now use `overflow-x: clip`, which does not break the Projects sticky stage.
- Project rows with two links sharing the same URL no longer collide on React keys, and the placeholder description no longer runs "outcome" into the following word.
- Blog index ordering: `getMediumPosts()` (`lib/medium.ts`) now sorts posts newest-first by `date` instead of trusting array order in `lib/medium-list.json`. The refresh script appends new slugs, so every freshly published post rendered as the _last_ card on `/blog`. The refresh script now also writes the snapshot newest-first, and unit tests cover append-order input, missing/invalid dates (sorted last), and stable ordering for equal timestamps.
- `refresh-medium-feed.yml` checked for and committed `lib/medium-feed.json` — deleted by the content-addressed snapshot migration — while the refresh script actually writes `lib/medium-list.json` + `lib/posts-data/`. The change check therefore always came back empty and every scheduled or manual refresh was a silent no-op. It now detects changes via `git status --porcelain` (which also sees brand-new per-post files) and commits the real snapshot paths.
- `refresh-feed.mjs` wrote `date: postFile.isoDate` into `medium-list.json` entries for new/updated posts — `undefined` (silently dropped by `JSON.stringify`) since the per-post field was renamed to `date` in 7d0c11d, so new list entries lost their date. Now writes `postFile.date`.
- Blog routes are now pure build-time SSG: removed the vestigial `revalidate = 43200` from `app/blog/page.tsx`, `app/blog/[slug]/page.tsx`, and `app/sitemap.ts` (plus the inert copy on the OG route — it reads searchParams, so route handlers are uncached regardless). The snapshot is baked into each deployment, so ISR re-renders could never produce new HTML — they only reopened the cold-re-render path whose jsdom bundling 500s intermittently broke GoogleBot indexing and LinkedIn unfurl previews (issue #2). Deployments are the cache boundary.
- Light-theme contrast failures site-wide: `--text-secondary` moved from `#adadad` (2.2:1) to `#5b6472` (5.7:1), the brand accent from `#3c83f6` (3.5:1) to `#2563eb` (4.95:1), and cyan-as-text (1.5:1) replaced by a text-safe `--brand-color-ink` (`#0e7490`, 5.1:1). `--brand-color-light` is now documented as decorative-only. Dark-theme accent raised from 5.1:1 to 8.6:1 (`#7fb2ff`).
- Carousel pagination dots (30% → 70% of `--text-secondary`) and section-nav indicators (0.35 → 0.5 opacity) now clear the 3:1 non-text threshold.
- Focus rings are visible on every interactive element (`:focus-visible`, 2px brand outline with offset) instead of relying on component-specific and inconsistent styles.

### Removed

- `public/googlec0f592f80742d3e8.html` (personal Google Search Console token).
- `public/images/ali-avatar.webp`, `public/images/faceshot.webp`, and all `public/images/projects/*.webp` (personal photos).
- `app/components/sections/ProjectSection/Projects.tsx` — data moved to `app/config/ProjectsConfig.tsx`.
- Bare `// TODO` and `Parser.Output<any>` in `lib/medium.ts` — `parseMediumFeed` is now typed as `Parser.Output<MediumFeedItem>`.
- `// eslint-disable-next-line` for `no-explicit-any` in `lib/medium.ts`.

## 0.1.0 — Initial open-source release

- Republished as a MIT-licensed template.
- `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CHANGELOG.md` added.
- `.github/ISSUE_TEMPLATE/{bug,feature}.md` and `.github/PULL_REQUEST_TEMPLATE.md` added.

# Portfolio Blog Starter

A Next.js App Router portfolio + blog starter. Animated single-page home, dynamic Open Graph cards, Medium-sourced blog, Tailwind v4 + SCSS, MIT-licensed.

![Next.js](https://img.shields.io/badge/Next.js-16-black)
![TypeScript](https://img.shields.io/badge/TypeScript-5-blue)
![Tailwind](https://img.shields.io/badge/Tailwind-v4-38bdf8)
![License](https://img.shields.io/badge/license-MIT-green)

![Portfolio preview](./public/images/avatar-placeholder.webp)

## Features

- **Animated sections** powered by [motion](https://motion.dev) — staggered entrance, scroll-spy, magnetic buttons.
- **Real-time WebGL neural scene + scroll-driven Projects** — a lazily loaded Three.js neural core (faceted synapse polyhedron + glowing nodes/links + broken signal arcs) travels from the hero to a sticky Projects stage, shifting accent and pose per project while the graph/ontology nebula shader reacts. No video or frame-sequence assets; mobile, reduced-motion and no-WebGL visitors get a complete stacked project list.
- **Config-driven home page** — name, tagline, social, signature SVG, and metadata all live in `app/config/CommonConfig.ts`. Edit one file, the whole site updates.
- **Blog backed by a content-addressed Medium snapshot** — `lib/medium-list.json` (index) + `lib/posts-data/<slug>.json` (per-post) are merged from the live RSS feed by a daily GitHub Action that hashes each item and only rewrites what changed. Older posts that age out of Medium's ~10-item RSS window stay in the snapshot forever.
- **Dynamic Open Graph cards** — `app/og/route.tsx` renders a branded 1200×630 image per page and per blog post.
- **SEO built in** — sitemap, robots, JSON-LD `Person` and `BlogPosting` schemas, per-page metadata via `generateMetadata`.
- **Dark mode** — class-based, no flash on first paint (`ThemeInitializerScript` runs `beforeInteractive`).
- **PWA manifest** + favicons.
- **Vercel Analytics + Speed Insights** wired up.
- **Two test layers** — Vitest unit tests for pure logic, Playwright e2e smoke tests against a real production build.

## Quick start

```bash
npm ci
cp .env.example .env.local      # edit the three values — see "Configuration" below
npm run dev                      # http://localhost:3000
```

## Customization

Most users only need to edit two places:

1. **`app/config/CommonConfig.ts`** — your name, role, hero image, signature SVG path, social links, location, contact email, and every SEO field. The OG card, sitemap, layout metadata, and JSON-LD all read from this file.
2. **`app/config/AboutConfig.ts`**, **`ExperienceConfig.ts`**, **`ReviewsConfig.ts`**, **`ProjectsConfig.tsx`** — bio, experience timeline, testimonials, and project list. The corresponding sections render the contents of these arrays verbatim.
3. Drop your project cover art under `public/images/projects/` and reference it from each `coverImage` field in `ProjectsConfig.tsx`. Set the optional `coverAspectRatio` (width / height, e.g. `3 / 4` for a portrait cover) so the stage and card frames match the artwork without cropping it; it defaults to `4 / 3`.

To remove the placeholder portrait, replace `public/images/avatar-placeholder.webp` with your own (any reasonable size; the component renders at 356×466 in the hero and 200×274 in the blog-post footer).

To use your own signature instead of the placeholder initials, set `CommonConfig.signature.signaturePathD` to the `d` attribute of an SVG `<path>` of your signature. Leave it as `""` to skip the signature.

## Configuration

Environment variables (see [`.env.example`](.env.example)):

| Var                    | Required?  | Purpose                                                                                                                                                            |
| ---------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SITE_URL` | Production | Canonical URL used in sitemap, OG tags, JSON-LD. Vercel preview auto-resolves via `VERCEL_URL` if unset.                                                           |
| `NEXT_PUBLIC_GA_ID`    | Optional   | Google Analytics 4 measurement ID (e.g. `G-XXXXXXXXXX`). Empty disables analytics.                                                                                 |
| `MEDIUM_USERNAME`      | Optional   | Medium handle (no `@`) used by the refresh script (`refresh-medium-feed.yml` + skill). Empty disables refreshes. `/blog` reads from the snapshot, not the network. |

Everything else lives in code under `app/config/`. See [`CONTRIBUTING.md`](CONTRIBUTING.md) for the schema-stability policy that keeps your fork forward-compatible.

## Project structure

```
app/
├── config/                     # Site identity — edit values, not the components
│   ├── CommonConfig.ts         #   name, social, hero, OG metadata, signature
│   ├── AboutConfig.ts          #   bio, stats, marquee tech
│   ├── ExperienceConfig.ts     #   experience timeline
│   ├── ReviewsConfig.ts        #   testimonials
│   └── SectionConfig.ts        #   section registry (drives nav + headers)
├── components/
│   ├── sections/               # One folder per home-page section (Projects = sticky stage + rows)
│   ├── scene/                  # Three.js neural core, shared palette/state, flyPath math (+ test)
│   ├── ShaderBackground/       # WebGL2 neural-nebula background (reacts to scene state)
│   ├── Menu/                   # Radial nav, theme toggle, sound toggle
│   ├── Section/                # forwardRef + scroll-spy wrapper
│   ├── Footer/, Breadcrumb/, …
│   └── icons/                  # Icons.tsx registry + custom SVGs
├── blog/                       # /blog route + per-post page + utils
├── og/route.tsx                # Dynamic OG image generator
├── sitemap.ts, robots.ts       # SEO routes
├── layout.tsx, page.tsx        # Root layout + home page
└── global.css                  # Tailwind v4 + theme tokens
lib/                            # Pure helpers (medium, sanitize, revalidate, scrollToSection, lenis, sound, signature)
tests/e2e/                      # Playwright smoke + scrollytelling/scene tests
.agents/skills/                 # Project skills + vendored design/engineering skills (see credits below)
.opencode/                      # Impeccable skill + /impeccable command for OpenCode
skills-lock.json                # Pinned third-party skill sources/hashes
```

## Scripts

```bash
npm run dev          # Next.js dev server
npm run build        # Production build
npm run start        # Serve the production build
npm run lint         # eslint .
npm run typecheck    # tsc --noEmit
npm run test         # Vitest unit tests (one-shot)
npm run test:watch   # Vitest in watch mode
npm run test:e2e     # Playwright e2e (builds + starts prod server on :3000)
npm run fix          # eslint --fix && prettier --write
npm run analyze      # Bundle analyzer output
```

## Deployment

### Vercel

The fastest path. After forking:

1. Push the repo to your GitHub.
2. Import on [vercel.com/new](https://vercel.com/new) — Vercel auto-detects Next.js.
3. Set the three env vars from the [Configuration table](#configuration) in **Settings → Environment Variables** for Production.
4. Deploy.

The `refresh-medium-feed.yml` workflow runs daily and on manual dispatch. It calls the merge-on-hash refresh script — every existing post that's still in the live RSS window gets a per-post file write only if its content changed; new posts are appended; older posts in the snapshot are kept. Set `MEDIUM_USERNAME` as a repo variable at **Settings → Secrets and variables → Actions → Variables** so the workflow can read it.

### Other hosts

Any Next.js-compatible host works — set the three env vars, run `npm ci && npm run build`, and serve with `npm start`. The `refresh-medium-feed.yml` workflow only runs on GitHub Actions; for other CI, call the script directly with `npm run refresh:medium` (bakes `MEDIUM_USERNAME=ali_farooqi` into the npm script, edit it for your handle) or `MEDIUM_USERNAME=... node .agents/skills/medium-feed-refresh/scripts/refresh-feed.mjs`.

## Testing

Unit tests run next to the code they cover (`*.test.ts`). E2E tests live in `tests/e2e/`.

```bash
npm run test                # Vitest, one-shot
npm run test:watch          # Vitest, watch mode
npm run test:e2e            # Playwright (builds + starts prod server on :3000)

# First time you run e2e locally, install the browser:
npx playwright install chromium
```

CI runs all of `lint`, `typecheck`, `build`, `test`, `test:e2e`, plus a personal-data guard on every PR.

## Design & engineering skills

The interface, motion and WebGL work here was designed and reviewed with a small, vendored set of open-source agent skills. Huge thanks to their authors for sharing their craft:

- **[Impeccable](https://github.com/pbakaus/impeccable)** by **Paul Bakaus** (Apache-2.0) — design vocabulary, critique/audit/polish playbooks and the deterministic anti-slop detector. Installed project-locally for OpenCode under `.opencode/skills/impeccable/` with the `/impeccable` command in `.opencode/commands/`.
- **[Emil Kowalski's skills](https://github.com/emilkowalski/skills)** by **Emil Kowalski** (MIT) — design-engineering and motion judgement. A curated set lives in `.agents/skills/`: `emil-design-eng`, `animate`, `review-animations`, `animation-performance`, `fix-layout-shift`, `interrupt-ui`, and `learn-taste`.
- **[Taste Skill](https://github.com/Leonxlnx/taste-skill)** by **Leonxlnx** (MIT) — art direction, plain-language copy and local browser checks. `design-taste-frontend` and `taste-copywriting` were installed from the compact v2.6 release archives into `.agents/skills/`.

Each third-party skill keeps its own license. `skills-lock.json` pins sources and content hashes (`npx skills install` restores the `.agents/skills/` set; Impeccable is installed with `npx impeccable install --providers=opencode --scope=project`); the skills are development tooling only and are not shipped in the built site. Thank you, Paul, Emil, and Leonxlnx — these are generous, high-craft contributions to the open-source agent ecosystem.

## Contributing

See [`CONTRIBUTING.md`](CONTRIBUTING.md). Bug reports → [bug template](https://github.com/alifarooqi/portfolio-blog-starter/issues/new?template=bug.md). Feature ideas → [feature template](https://github.com/alifarooqi/portfolio-blog-starter/issues/new?template=feature.md). Security issues → [`SECURITY.md`](SECURITY.md).

This project follows a [Code of Conduct](CODE_OF_CONDUCT.md).

## License

[MIT](LICENSE).

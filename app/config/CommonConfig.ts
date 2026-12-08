import { IconKey } from "app/components/icons/Icons";

interface SocialLink {
  name: string;
  link: string;
  iconKey?: IconKey;
}

interface SignatureConfig {
  viewBox: string;
  /** SVG path for the signature mark.
   *
   *  Rendered as a **single stroked line**, not a filled glyph: the hero draws
   *  it on, the page-transition cover and the OG card reuse it. The template
   *  ships a sample flourish so the layout has a mark out of the box; replace
   *  it with your own export (and update `viewBox` to match).
   *
   *  Empty string disables the SVG entirely — the hero and OG card skip it, and
   *  the transition cover falls back to a monogram. */
  signaturePathD: string;
}

interface CommonConfigType {
  // Identity
  name: string;
  /** Short display name — used in the PWA webmanifest and other tight spaces. */
  shortName: string;
  /** One-line role, e.g. "Software Engineer". Used in JSON-LD and the OG card. */
  role: string;
  /** "City, Country" or similar. Empty string hides it. */
  location: string;

  // Hero (TopSection)
  heroImage: string;
  heroImageAlt: string;

  // Signature mark (optional). Treated as a single stroked path — the hero
  // animates it drawing on, and the transition cover + OG card reuse it. Ships
  // with a sample flourish; see SignatureConfig above for how to replace it.
  signature: SignatureConfig;

  // Typewriter taglines in the hero. Each is shown for ~2s, then the next.
  taglines: string[];

  // About the writer (rendered at the bottom of every blog post).
  avatarImage: string;
  avatarImageAlt: string;
  writerBio: string;

  // Contact section
  email: string;
  emailSubject: string;
  emailBody: string;
  /** Shown in the Contact section — confirm wording before relying on it. */
  availability: string;

  // SEO
  /** og:site_name and PWA display label. */
  siteName: string;
  ogTitle: string;
  ogDescription: string;
  ogKeywords: string[];
  ogImageAlt: string;
  /** Default OG card title rendered by app/og/route.tsx. */
  ogFallbackTitle: string;
  /** Default OG card subtitle rendered by app/og/route.tsx. */
  ogFallbackSubtitle: string;
  /** Last-resort canonical site URL when no env var is set (dev / CI). */
  siteUrlFallback: string;

  // Social links — rendered in the hero, footer, and as the Contact CV link.
  social: SocialLink[];
}

/**
 * Resolve a social entry's link by its iconKey — the single lookup every
 * surface should use (hero buttons, footer, contact CV link), so there is
 * one place that knows how entries are keyed.
 */
export const getSocialLink = (key: IconKey): string | undefined =>
  CommonConfig.social.find((s) => s.iconKey === key)?.link;

const CommonConfig: CommonConfigType = {
  name: "Your Name",
  shortName: "Me",
  role: "Software Engineer",
  location: "",

  heroImage: "/images/avatar-placeholder.webp",
  heroImageAlt: "Your portrait",

  signature: {
    // Sample flourish (path D from a candidate comparison, not a real
    // signature). Replace with your own export and matching viewBox.
    viewBox: "0 0 600 240",
    signaturePathD:
      "M40 178C52 148 62 106 72 70C78 48 92 44 94 62C96 86 80 120 68 140C58 158 52 172 62 180C76 190 104 172 122 148C138 126 150 92 158 66C164 46 176 44 178 62C180 86 166 122 156 144C148 164 154 176 168 172C186 166 202 142 216 116C226 96 238 88 246 96C254 104 250 122 240 140C230 158 228 170 242 172C260 174 282 154 302 134C326 110 354 98 386 102C416 106 440 118 468 120C496 122 520 114 544 106M108 202C202 218 330 212 452 196C486 191 512 192 538 184",
  },

  taglines: ["Software Engineer", "Open Source Contributor", "Tech Enthusiast"],

  avatarImage: "/images/avatar-placeholder.webp",
  avatarImageAlt: "Your Name",
  writerBio:
    "Tell visitors who you are in a sentence or two. Edit this in app/config/CommonConfig.ts.",

  email: "you@example.com",
  emailSubject: "Reaching out from your portfolio",
  emailBody: "Hi,\n\nI found your portfolio and wanted to connect about ",
  availability: "Available for new opportunities",

  siteName: "Your Name Portfolio",
  ogTitle: "Your Name | Software Engineer",
  ogDescription:
    "Your portfolio and projects. Edit app/config/CommonConfig.ts to update this and other site-wide values.",
  ogKeywords: ["portfolio", "template", "nextjs"],
  ogImageAlt: "Portfolio preview",
  ogFallbackTitle: "Your Name | Software Engineer",
  ogFallbackSubtitle: "Build · Ship · Iterate",
  siteUrlFallback: "https://example.com",

  social: [],
};

export default CommonConfig;

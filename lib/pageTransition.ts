/**
 * Eligibility logic for the page-transition cover overlay.
 *
 * Kept as pure functions (no DOM, no React) so the rules can be unit-tested
 * the same way `lib/sanitize.ts` and `app/blog/utils.ts` are. The component
 * (`app/components/PageTransition/PageTransition.tsx`) owns the timing state
 * machine and calls `isInternalNavLink` on every document click.
 */

export interface NavLinkInput {
  /** Raw `href` attribute value of the clicked anchor. */
  href: string | null | undefined;
  /** Pathname the user is currently on, e.g. `window.location.pathname`. */
  currentPath: string;
  /** `window.location.origin`, used to resolve relative hrefs. */
  origin: string;
  /** The anchor's `target` attribute, if present. */
  target?: string | null;
  /** Whether the anchor carries a `download` attribute. */
  download?: boolean;
  /** `MouseEvent.button` — only the primary button (0) navigates. */
  button?: number;
  /** True when meta/ctrl/shift/alt was held, which means "open elsewhere". */
  modifier?: boolean;
}

/**
 * Strips trailing slashes so `/blog/` and `/blog` compare equal, while `/`
 * stays `/`. Next's `usePathname()` and `URL.pathname` don't always agree on
 * the trailing slash, and a false negative here means the overlay never lifts.
 */
export function normalizePath(path: string): string {
  if (!path) return "/";
  const trimmed = path.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

/**
 * True when clicking this anchor should play the cover overlay: a normal
 * left-click on a same-origin page link that actually changes the route.
 *
 * Everything else — new-tab links, downloads, mailto/tel, hash anchors,
 * modifier clicks, middle-clicks, and links back to the current page — is
 * excluded so the overlay never intrudes on behaviour the browser or the
 * user expects.
 */
export function isInternalNavLink({
  href,
  currentPath,
  origin,
  target,
  download = false,
  button = 0,
  modifier = false,
}: NavLinkInput): boolean {
  if (!href) return false;
  if (button !== 0) return false;
  if (modifier) return false;
  if (download) return false;
  // `_self` is the same as no target; anything else (_blank, _parent, a
  // named frame) leaves this document.
  if (target && target !== "_self") return false;

  // Bare hash anchors are in-page scrolls (SectionNav, "Projects" CTA).
  if (href.startsWith("#")) return false;

  let url: URL;
  try {
    url = new URL(href, origin);
  } catch {
    return false;
  }

  // Rejects mailto:, tel:, javascript:, and anything else non-http(s).
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  // Rejects protocol-relative (`//example.com`) and absolute cross-origin URLs.
  if (url.origin !== origin) return false;

  // Same route: a query-string change or a no-op link needs no cover.
  return normalizePath(url.pathname) !== normalizePath(currentPath);
}

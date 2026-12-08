import { ImageResponse } from "next/og";
import CommonConfig from "@/app/config/CommonConfig";
import { REVALIDATE_INTERVAL_SECONDS } from "@/lib/revalidate";
import { signatureAspectRatio, signatureStrokeWidth } from "@/lib/signature";

// Dynamic OG card generator. Renders a branded dark card (matches the site's
// sci-fi aesthetic) with the signature SVG, the page/post title, and a name +
// role footer. Title + subtitle come from query params so the same template
// serves the home page and each blog post.
//
// Satori (next/og's renderer) requires explicit `display: flex` on every div
// with children and plain `style` objects — Tailwind `tw=` classes work but
// `style` is more reliable for layered layouts. Custom fonts would require an
// edge-compatible font fetch; the signature SVG carries enough branding that
// the system sans is fine.
//
// Dynamic route (reads searchParams) — Next route handlers that use the
// request are uncached by default, so the former `export const revalidate`
// was inert here and was removed along with the blog routes' ISR. The real
// caching is the explicit cache-control header below: Vercel's edge caches
// each rendered card for s-maxage and serves stale up to a week while
// revalidating (the TTL comes from lib/revalidate.ts).

export function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const title = searchParams.get("title") || CommonConfig.ogFallbackTitle;
  const subtitle = searchParams.get("subtitle") || CommonConfig.ogFallbackSubtitle;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        backgroundColor: "#0f131a",
        display: "flex",
        flexDirection: "column",
        position: "relative",
      }}
    >
      {/* Brand-blue accent bar across the top */}
      <div style={{ height: 10, width: "100%", backgroundColor: "#7fb2ff", display: "flex" }} />

      {/* Signature + content */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          flex: 1,
          padding: "0 80px",
        }}
      >
        {/* Signature glyph — the strongest piece of visual identity.
            Empty signaturePathD skips the SVG so the layout doesn't reserve
            space for an invisible glyph. Matches TopSection's behavior.

            Stroked, not filled: the signature is a single-line drawing (the
            hero draws it on the same way). `fill` here rendered open paths as
            slivers. Height follows the viewBox ratio so exports of any
            proportions sit correctly. */}
        {CommonConfig.signature.signaturePathD && (
          <svg
            viewBox={CommonConfig.signature.viewBox}
            style={{
              width: 300,
              height: Math.round(300 / signatureAspectRatio(CommonConfig.signature.viewBox)),
              marginBottom: 20,
            }}
          >
            <path
              d={CommonConfig.signature.signaturePathD}
              fill="none"
              stroke="#7fb2ff"
              strokeWidth={signatureStrokeWidth(CommonConfig.signature.viewBox)}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}

        {/* Title (page name or blog post title) */}
        <div
          style={{
            color: "#fafafa",
            fontSize: 56,
            fontWeight: 700,
            lineHeight: 1.15,
            display: "flex",
          }}
        >
          {title}
        </div>

        {/* Subtitle / tagline */}
        <div
          style={{
            color: "#c3ccdb",
            fontSize: 30,
            marginTop: 18,
            display: "flex",
          }}
        >
          {subtitle}
        </div>
      </div>

      {/* Footer: name + role */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          padding: "0 80px 50px",
          color: "#7fb2ff",
          fontSize: 26,
          letterSpacing: 1,
        }}
      >
        {CommonConfig.name} · {CommonConfig.role}
      </div>
    </div>,
    {
      width: 1200,
      height: 630,
      headers: {
        "cache-control": `public, s-maxage=${REVALIDATE_INTERVAL_SECONDS}, stale-while-revalidate=604800`,
      },
    }
  );
}

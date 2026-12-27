"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import Image from "next/image";
import Link from "next/link";
import clsx from "clsx";

import Button from "@/app/components/Button/Button";
import { getIcon } from "@/app/components/icons/Icons";
import { useIsDarkMode } from "@/app/components/Menu/useIsDarkMode";
import { ACCENT_MAX_CYCLE, projectAccentHex } from "@/app/components/scene/scenePalette";
import { setAmbientAccentSlot } from "@/app/components/scene/sceneState";
import { playSound } from "@/lib/sound";
import { scrollToElementCentered } from "@/lib/scrollToSection";
import type { MediumPost } from "@/lib/medium";
import { postAccentSlot } from "./blogAccent";

const ACTIVE_BAND = "-45% 0px -45% 0px";
const RAIL_SCROLL_LOCK_MS = 1000;

function formatPostDate(date?: string): string {
  if (!date) return "";
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return "";
  // Fixed UTC + locale so server HTML and client hydration always agree.
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function postHref(post: MediumPost): string {
  return post.slug ? `/blog/${post.slug}` : (post.link ?? "/blog");
}

function accentStyle(hex: string): CSSProperties {
  return { "--post-accent": hex } as CSSProperties;
}

/**
 * Blog index as a scrollytelling "sticky figure + normal-scroll steps",
 * mirroring Projects:
 *
 *   Desktop, no reduced-motion preference:
 *     left  = sticky stage (active post's cover + title/date + chapter rail),
 *     right = normal-scrolling post rows (one post per beat).
 *     No pinning per post and no wheel/touch interception.
 *
 *   Mobile / tablet / reduced motion / no JS:
 *     every row is a self-contained frosted card with cover, number, title,
 *     date, subtitle and a Read article action; the stage is hidden.
 *
 * The active row is the one nearest the viewport reading line via an
 * IntersectionObserver. Its deterministic post hue drives both the row/stage
 * UI accents and sceneState's ambient nebula slot, so the background colour
 * follows the scroll like Projects.
 */
export default function BlogList({ posts }: { posts: MediumPost[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const rowRefs = useRef<Array<HTMLLIElement | null>>([]);
  const lockUntilRef = useRef(0);
  const lockTimeoutRef = useRef<number | null>(null);
  const isDark = useIsDarkMode();
  const count = posts.length;

  const postSlot = useCallback((post: MediumPost) => postAccentSlot(post.slug ?? ""), []);
  const postAccent = useCallback(
    (post: MediumPost) =>
      projectAccentHex(isDark ? "dark" : "light", postSlot(post), ACCENT_MAX_CYCLE),
    [isDark, postSlot]
  );

  const activePost = posts[Math.min(activeIndex, Math.max(0, count - 1))];

  // Publish the active post's hue to the shader's ambient accent slot.
  useEffect(() => {
    if (!activePost) return;
    setAmbientAccentSlot(postSlot(activePost));
  }, [activePost, postSlot]);

  useEffect(
    () => () => {
      if (lockTimeoutRef.current !== null) window.clearTimeout(lockTimeoutRef.current);
      lockTimeoutRef.current = null;
      setAmbientAccentSlot(null);
    },
    []
  );

  // The row that owns the viewport's reading line (nearest row centre).
  const pickActiveIndex = useCallback((): number | null => {
    const readingLine = window.innerHeight * 0.5;
    let bestIndex: number | null = null;
    let bestDistance = Infinity;

    rowRefs.current.forEach((row, index) => {
      if (!row) return;
      const rect = row.getBoundingClientRect();
      if (rect.bottom <= 0 || rect.top >= window.innerHeight) return;
      const distance = Math.abs(rect.top + rect.height / 2 - readingLine);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });

    return bestIndex;
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const rows = rowRefs.current.filter((row): row is HTMLLIElement => row !== null);
    if (rows.length === 0) return;

    const updateFromLayout = () => {
      if (performance.now() < lockUntilRef.current) return;
      const next = pickActiveIndex();
      if (next !== null) setActiveIndex(next);
    };

    const observer = new IntersectionObserver(updateFromLayout, {
      rootMargin: ACTIVE_BAND,
      threshold: 0,
    });
    rows.forEach((row) => observer.observe(row));

    updateFromLayout();
    return () => observer.disconnect();
  }, [count, pickActiveIndex]);

  const handleSelect = useCallback(
    (index: number) => {
      const row = rowRefs.current[index];
      if (!row) return;

      setActiveIndex(index);
      playSound("select");

      lockUntilRef.current = performance.now() + RAIL_SCROLL_LOCK_MS;
      if (lockTimeoutRef.current !== null) window.clearTimeout(lockTimeoutRef.current);
      lockTimeoutRef.current = window.setTimeout(() => {
        lockTimeoutRef.current = null;
        const next = pickActiveIndex();
        if (next !== null) setActiveIndex(next);
      }, RAIL_SCROLL_LOCK_MS);

      scrollToElementCentered(row);
    },
    [pickActiveIndex]
  );

  if (count === 0 || !activePost) return null;

  return (
    <div className="blog-story" data-active-index={activeIndex}>
      <aside className="blog-stage" style={accentStyle(postAccent(activePost))}>
        <div className="blog-stage__frame glass-card" aria-hidden="true">
          <div className="blog-stage__media">
            {posts.map((post, index) =>
              post.image ? (
                <Image
                  key={post.slug ?? index}
                  className={clsx("blog-stage__image", index === activeIndex && "is-active")}
                  src={post.image}
                  alt=""
                  fill
                  sizes="(min-width: 1024px) 36vw, 100vw"
                />
              ) : null
            )}
            {!activePost.image && (
              <span className="blog-stage__placeholder">{getIcon("blog")}</span>
            )}
          </div>
          <div className="blog-stage__caption">
            <span className="blog-stage__count">
              {String(activeIndex + 1).padStart(2, "0")}
              <span aria-hidden="true"> / </span>
              {String(count).padStart(2, "0")}
            </span>
            <span className="blog-stage__caption-title">{activePost.title ?? "Untitled"}</span>
            {activePost.date && (
              <span className="blog-stage__caption-meta">{formatPostDate(activePost.date)}</span>
            )}
          </div>
        </div>

        <div className="blog-stage__controls">
          <span className="blog-stage__hint" aria-hidden="true">
            Scroll to read
          </span>
          <div className="blog-stage__rail" role="group" aria-label="Blog posts">
            {posts.map((post, index) => {
              const isActive = index === activeIndex;
              return (
                <button
                  key={post.slug ?? index}
                  type="button"
                  className={clsx("blog-stage__dot", isActive && "is-active")}
                  style={accentStyle(postAccent(post))}
                  aria-label={`Scroll to ${post.title ?? "post"}`}
                  aria-current={isActive ? "true" : undefined}
                  onClick={() => handleSelect(index)}
                >
                  <span className="blog-stage__dot-bar" aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      </aside>

      <ol className="blog-list">
        {posts.map((post, index) => {
          const isActive = index === activeIndex;
          const href = postHref(post);
          const title = post.title ?? "Untitled";
          const date = formatPostDate(post.date);
          return (
            <li
              key={post.slug ?? index}
              ref={(node) => {
                rowRefs.current[index] = node;
              }}
              id={`blog-post-${index + 1}`}
              className={clsx("blog-row", isActive && "is-active")}
              data-accent-slot={postSlot(post)}
              style={accentStyle(postAccent(post))}
            >
              <article className="blog-row__article" aria-labelledby={`blog-title-${index}`}>
                <div className="blog-row__media" aria-hidden="true">
                  {post.image ? (
                    <Image
                      className="blog-row__image"
                      src={post.image}
                      alt=""
                      fill
                      sizes="(min-width: 768px) 720px, 100vw"
                    />
                  ) : (
                    <span className="blog-row__placeholder">{getIcon("blog")}</span>
                  )}
                </div>

                <header className="blog-row__header">
                  <span className="blog-row__number" aria-hidden="true">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <div className="blog-row__heading">
                    <h2 id={`blog-title-${index}`} className="blog-row__title">
                      <Link
                        href={href}
                        className="blog-row__title-link"
                        onMouseEnter={() => playSound("hover")}
                        onClick={() => playSound("select")}
                      >
                        {title}
                      </Link>
                    </h2>
                    {date && (
                      <p className="blog-row__meta">
                        {getIcon("schedule", "blog-row__meta-icon")}
                        <time dateTime={post.date}>{date}</time>
                      </p>
                    )}
                  </div>
                </header>

                {post.subtitle && <p className="blog-row__description">{post.subtitle.trim()}</p>}

                <div className="blog-row__links">
                  <Button
                    href={href}
                    variant="secondary"
                    icon={getIcon("arrowOutward")}
                    iconPosition="after"
                    className="blog-row__link"
                  >
                    Read article
                  </Button>
                </div>
              </article>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

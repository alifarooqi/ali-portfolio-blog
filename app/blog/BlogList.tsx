"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import Image from "next/image";
import Link from "next/link";
import clsx from "clsx";
import { AnimatePresence, motion, type Transition } from "motion/react";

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
const SCROLLY_QUERY = "(min-width: 1024px) and (prefers-reduced-motion: no-preference)";
// On-screen move: strong ease-in-out, under 300ms (per the animation skill).
const COVER_TRANSITION: Transition = {
  duration: 0.28,
  ease: [0.77, 0, 0.175, 1],
};

function subscribeScrolly(callback: () => void) {
  const mql = window.matchMedia(SCROLLY_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getScrollySnapshot() {
  return window.matchMedia(SCROLLY_QUERY).matches;
}

function getScrollyServerSnapshot() {
  // SSR + hydration render the static stacked layout; the shared cover
  // transition only activates after hydration on the desktop scrolly tier.
  return false;
}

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

function postKey(post: MediumPost, index: number): string {
  return post.slug ?? String(index);
}

function accentStyle(hex: string): CSSProperties {
  return { "--post-accent": hex } as CSSProperties;
}

/**
 * Blog index as a scrollytelling "sticky figure + normal-scroll steps",
 * mirroring Projects:
 *
 *   Desktop (≥1024px, motion OK):
 *     left  = vertically centred sticky cover stage; non-active rows show a
 *             small faded thumbnail on their left that morphs into the stage
 *             when that row becomes active.
 *     right = normal-scrolling post rows, each entirely clickable; no CTA
 *             button, no pinning per post, no wheel/touch interception.
 *
 *   <1024px / reduced motion / no JS:
 *     centred max-width grid (1 col, 2 cols from 768px) of clickable frosted
 *     cards matching the old blog index; the stage is hidden.
 *
 * The active row is the one nearest the viewport reading line via an
 * IntersectionObserver. Its deterministic post hue drives the row/stage
 * accents and sceneState's ambient nebula slot, so the background colour
 * follows the scroll like Projects.
 */
export default function BlogList({ posts }: { posts: MediumPost[] }) {
  const [activeIndex, setActiveIndex] = useState(0);
  const rowRefs = useRef<Array<HTMLLIElement | null>>([]);
  const stageMediaRef = useRef<HTMLDivElement | null>(null);
  const activeIndexRef = useRef(0);
  const [flight, setFlight] = useState<{
    key: string;
    from: { dx: number; dy: number; scale: number } | null;
  }>({ key: "", from: null });
  const lockUntilRef = useRef(0);
  const lockTimeoutRef = useRef<number | null>(null);
  const isDark = useIsDarkMode();
  const isScrolly = useSyncExternalStore(
    subscribeScrolly,
    getScrollySnapshot,
    getScrollyServerSnapshot
  );
  const count = posts.length;

  const postSlot = useCallback((post: MediumPost) => postAccentSlot(post.slug ?? ""), []);
  const postAccent = useCallback(
    (post: MediumPost) =>
      projectAccentHex(isDark ? "dark" : "light", postSlot(post), ACCENT_MAX_CYCLE),
    [isDark, postSlot]
  );

  const activePost = posts[Math.min(activeIndex, Math.max(0, count - 1))];

  // Measure the incoming row's thumbnail vs the stage media so the cover can
  // FLIP from the small thumbnail into the main slot. Returns null when the
  // scrolly stage is hidden or the target thumbnail is off-screen.
  const measureFlight = useCallback(
    (index: number): { dx: number; dy: number; scale: number } | null => {
      const row = rowRefs.current[index];
      const stage = stageMediaRef.current;
      if (!row || !stage) return null;
      const thumb = row.querySelector<HTMLElement>(".blog-row__thumb-slot");
      if (!thumb) return null;
      const t = thumb.getBoundingClientRect();
      const s = stage.getBoundingClientRect();
      if (s.width <= 1 || s.height <= 1 || t.width <= 1) return null;
      const onScreen =
        t.bottom > 0 && t.top < window.innerHeight && t.right > 0 && t.left < window.innerWidth;
      if (!onScreen) return null;
      return {
        dx: t.left + t.width / 2 - (s.left + s.width / 2),
        dy: t.top + t.height / 2 - (s.top + s.height / 2),
        scale: t.width / s.width,
      };
    },
    []
  );

  const activateIndex = useCallback(
    (next: number) => {
      if (!posts[next] || next === activeIndexRef.current) return;
      setFlight({
        key: postKey(posts[next], next),
        from: measureFlight(next),
      });
      activeIndexRef.current = next;
      setActiveIndex(next);
    },
    [measureFlight, posts]
  );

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
      if (next !== null) activateIndex(next);
    };

    const observer = new IntersectionObserver(updateFromLayout, {
      rootMargin: ACTIVE_BAND,
      threshold: 0,
    });
    rows.forEach((row) => observer.observe(row));

    updateFromLayout();
    return () => observer.disconnect();
  }, [count, pickActiveIndex, activateIndex]);

  const handleSelect = useCallback(
    (index: number) => {
      const row = rowRefs.current[index];
      if (!row) return;

      activateIndex(index);
      playSound("select");

      lockUntilRef.current = performance.now() + RAIL_SCROLL_LOCK_MS;
      if (lockTimeoutRef.current !== null) window.clearTimeout(lockTimeoutRef.current);
      lockTimeoutRef.current = window.setTimeout(() => {
        lockTimeoutRef.current = null;
        const next = pickActiveIndex();
        if (next !== null) activateIndex(next);
      }, RAIL_SCROLL_LOCK_MS);

      scrollToElementCentered(row);
    },
    [activateIndex, pickActiveIndex]
  );

  if (count === 0 || !activePost) return null;

  const activeKey = postKey(activePost, activeIndex);

  const flightFrom = isScrolly && flight.key === activeKey ? flight.from : null;
  // Off-screen / rail-jump arrivals get a gentle fade+scale when there is no
  // row thumbnail to FLIP from. Never start from scale(0).
  const coverInitial = flightFrom
    ? { x: flightFrom.dx, y: flightFrom.dy, scale: flightFrom.scale, opacity: 1 }
    : ({ opacity: 0.6, scale: 0.97 } as const);

  return (
    <div className="blog-story" data-active-index={activeIndex}>
      <aside className="blog-stage" style={accentStyle(postAccent(activePost))}>
        <div className="blog-stage__inner">
          <div className="blog-stage__frame glass-card" aria-hidden="true">
            <div className="blog-stage__media" ref={stageMediaRef}>
              <AnimatePresence initial={false}>
                <motion.div
                  key={`stage-${activeKey}`}
                  className="blog-stage__visual"
                  style={accentStyle(postAccent(activePost))}
                  initial={coverInitial}
                  animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
                  exit={{ opacity: 0, transition: { duration: 0.16, ease: "easeOut" } }}
                  transition={COVER_TRANSITION}
                >
                  {activePost.image ? (
                    <Image
                      className="blog-stage__image"
                      src={activePost.image}
                      alt=""
                      fill
                      sizes="(min-width: 1024px) 640px, 100vw"
                    />
                  ) : (
                    <span className="blog-stage__placeholder">{getIcon("blog")}</span>
                  )}
                </motion.div>
              </AnimatePresence>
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
                    key={postKey(post, index)}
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
        </div>
      </aside>

      <ol className="blog-list">
        {posts.map((post, index) => {
          const isActive = index === activeIndex;
          const href = postHref(post);
          const title = post.title ?? "Untitled";
          const date = formatPostDate(post.date);
          const key = postKey(post, index);
          return (
            <li
              key={key}
              ref={(node) => {
                rowRefs.current[index] = node;
              }}
              id={`blog-post-${index + 1}`}
              className={clsx("blog-row", isActive && "is-active")}
              data-accent-slot={postSlot(post)}
              style={accentStyle(postAccent(post))}
            >
              <Link
                href={href}
                className="blog-row__article"
                onMouseEnter={() => playSound("hover")}
                onClick={() => playSound("select")}
              >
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

                <div className="blog-row__thumb-slot" aria-hidden="true">
                  {isScrolly && (
                    <div className="blog-row__thumb">
                      {post.image ? (
                        <Image
                          className="blog-row__thumb-image"
                          src={post.image}
                          alt=""
                          fill
                          sizes="96px"
                        />
                      ) : (
                        <span className="blog-row__placeholder">{getIcon("blog")}</span>
                      )}
                    </div>
                  )}
                </div>

                <div className="blog-row__body">
                  <header className="blog-row__header">
                    <span className="blog-row__number" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div className="blog-row__heading">
                      <h2 id={`blog-title-${index}`} className="blog-row__title">
                        {title}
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
                </div>
              </Link>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

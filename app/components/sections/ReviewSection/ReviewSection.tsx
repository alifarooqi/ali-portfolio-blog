"use client";

import React, {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import clsx from "clsx";
import { MessageSquareQuote } from "lucide-react";
import Section from "../../Section/Section";
import SectionConfig from "../../../config/SectionConfig";
import MotionDiv from "../../animaiton/MotionDiv";
import { getIcon } from "../../icons/Icons";
import { zoomIn } from "../../animaiton/presets";
import { useIsDarkMode } from "../../Menu/useIsDarkMode";
import { accentHex, normalizeAccentSlot } from "../../scene/scenePalette";
import { TiltCard } from "../../TiltCard/TiltCard";
import { playSound } from "@/lib/sound";
import { scrollToElementCentered } from "@/lib/scrollToSection";
import ReviewsConfig, { Review } from "../../../config/ReviewsConfig";
import "./ReviewSection.scss";

const reviewSectionConfig = SectionConfig.find((section) => section.key === "review")!;

// A zero-height root band at the viewport midpoint: a review becomes active
// the moment the reading line enters its card, regardless of card length.
const ACTIVE_MARGIN = "-50% 0px -50% 0px";
const RAIL_SCROLL_LOCK_MS = 1000;

type AccentTheme = "light" | "dark";

function accentStyle(accent: string): CSSProperties {
  return { "--review-accent": accent } as CSSProperties;
}

/** First letters of the first two whitespace-separated tokens. */
function initialsOf(name: string): string {
  const tokens = name.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return "?";
  if (tokens.length === 1) return tokens[0].slice(0, 1).toUpperCase();
  return (tokens[0].slice(0, 1) + tokens[1].slice(0, 1)).toUpperCase();
}

/**
 * Glass testimonial card. The 3D tilt behavior comes from the shared
 * TiltCard wrapper — this component only owns the card's content.
 */
function ReviewCard({ review }: { review: Review }) {
  const { reviewer } = review;
  const initials = initialsOf(reviewer.name);

  return (
    <TiltCard className="tilt-card review-card glass-card">
      <span className="review-card__quote-mark" aria-hidden="true">
        {getIcon("formatQuote")}
      </span>

      <blockquote className="review-card__body">{review.quote}</blockquote>

      {review.footnote && <p className="review-card__footnote">{review.footnote}</p>}

      <div className="review-card__footer">
        <span className="review-avatar" aria-hidden="true">
          {initials}
        </span>
        <span className="review-attribution">
          <span className="review-attribution__name">{reviewer.name}</span>
          <span className="review-attribution__meta">
            {reviewer.title} · {reviewer.company}
          </span>
        </span>
      </div>
    </TiltCard>
  );
}

interface ReviewerRailProps {
  reviews: Review[];
  activeIndex: number;
  theme: AccentTheme;
  onSelect: (index: number) => void;
}

/**
 * Vertical chapter rail in the sticky right-hand header. Each button owns its
 * review's accent from the shared wheel; the active reviewer gets the accent
 * ring/glow and a springy scale while cards scroll in the left column.
 */
function ReviewerRail({ reviews, activeIndex, theme, onSelect }: ReviewerRailProps) {
  return (
    <div className="reviews-rail" role="group" aria-label="Reviewer chapters">
      {reviews.map((review, index) => {
        const isActive = index === activeIndex;
        return (
          <button
            key={review.reviewer.name}
            type="button"
            className={clsx("reviews-rail__dot", isActive && "is-active")}
            style={accentStyle(accentHex(theme, index))}
            data-accent-slot={normalizeAccentSlot(index)}
            aria-label={`Scroll to ${review.reviewer.name}'s review`}
            aria-current={isActive ? "true" : undefined}
            onClick={() => onSelect(index)}
          >
            <span className="reviews-rail__avatar" aria-hidden="true">
              {initialsOf(review.reviewer.name)}
            </span>
            <span className="reviews-rail__text">
              <span className="reviews-rail__name">{review.reviewer.name}</span>
              <span className="reviews-rail__meta">{review.reviewer.title}</span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

const ReviewSection = forwardRef<HTMLDivElement>((_, ref) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [stageFits, setStageFits] = useState(false);
  const cellRefs = useRef<Array<HTMLDivElement | null>>([]);
  const stepRefs = useRef<Array<HTMLDivElement | null>>([]);
  const lockUntilRef = useRef(0);
  const lockTimeoutRef = useRef<number | null>(null);
  const isDark = useIsDarkMode();
  const theme: AccentTheme = isDark ? "dark" : "light";
  const reviews = ReviewsConfig.reviews;
  const count = reviews.length;

  useEffect(
    () => () => {
      if (lockTimeoutRef.current !== null) window.clearTimeout(lockTimeoutRef.current);
      lockTimeoutRef.current = null;
    },
    []
  );

  // A pinned full-viewport slide stage feels much nicer than cards drifting
  // past, but only works when every card fits inside the viewport. Measure the
  // tallest card (review lengths vary a lot) and opt into staged slides only
  // when it fits with breathing room; otherwise keep the normal-flow fallback
  // so long reviews remain fully readable on short/narrow screens.
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let tallest = 0;
        for (const cell of cellRefs.current) {
          if (!cell) continue;
          const card = cell.querySelector<HTMLElement>(".review-card");
          if (card) tallest = Math.max(tallest, card.offsetHeight);
        }
        if (tallest === 0) return;
        const next = tallest + 40 <= window.innerHeight;
        setStageFits((previous) => (previous === next ? previous : next));
      });
    };
    measure();
    window.addEventListener("resize", measure);
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      for (const cell of cellRefs.current) if (cell) observer.observe(cell);
    }
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [count]);

  // The review card/slide that contains the viewport reading line. Using
  // containment (not nearest-centre) keeps short cards and the first/last
  // cards highlighted for their whole travel, even though the reviews have
  // very different heights. In staged mode the invisible step rows drive the
  // same calculation, one full-viewport slide at a time.
  const pickActiveIndex = useCallback((): number | null => {
    const readingLine = window.innerHeight * 0.5;
    const elements = stageFits ? stepRefs.current : cellRefs.current;
    let containing: number | null = null;

    elements.forEach((element, index) => {
      if (!element) return;
      const rect = element.getBoundingClientRect();
      if (rect.top <= readingLine && rect.bottom > readingLine) containing = index;
    });
    if (containing !== null) return containing;

    // Clamp at the section edges so scrolling up/down past the first or last
    // card keeps that edge review highlighted instead of waiting until its
    // centre reaches the reading line.
    const firstElement = elements[0];
    const lastElement = elements[elements.length - 1];
    if (firstElement && readingLine < firstElement.getBoundingClientRect().top) return 0;
    if (lastElement && readingLine >= lastElement.getBoundingClientRect().bottom) {
      return elements.length - 1;
    }
    return null;
  }, [stageFits]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const elements = (stageFits ? stepRefs.current : cellRefs.current).filter(
      (element): element is HTMLDivElement => element !== null
    );
    if (elements.length === 0) return;

    const updateFromLayout = () => {
      if (performance.now() < lockUntilRef.current) return;
      const next = pickActiveIndex();
      if (next !== null) setActiveIndex(next);
    };

    const observer = new IntersectionObserver(updateFromLayout, {
      rootMargin: ACTIVE_MARGIN,
      threshold: 0,
    });
    elements.forEach((element) => observer.observe(element));

    updateFromLayout();
    return () => observer.disconnect();
  }, [count, pickActiveIndex, stageFits]);

  const handleSelect = useCallback(
    (index: number, withSound = true) => {
      const target = stageFits ? stepRefs.current[index] : cellRefs.current[index];
      if (!target) return;

      setActiveIndex(index);
      if (withSound) playSound("select");

      lockUntilRef.current = performance.now() + RAIL_SCROLL_LOCK_MS;
      if (lockTimeoutRef.current !== null) window.clearTimeout(lockTimeoutRef.current);
      lockTimeoutRef.current = window.setTimeout(() => {
        lockTimeoutRef.current = null;
        const next = pickActiveIndex();
        if (next !== null) setActiveIndex(next);
      }, RAIL_SCROLL_LOCK_MS);

      scrollToElementCentered(target);
    },
    [pickActiveIndex, stageFits]
  );

  // Carousel wheel stepping in staged mode: one wheel/trackpad gesture
  // advances at most one review slide, regardless of delta magnitude or
  // momentum. At the first/last slide the gesture is left to native scroll so
  // the reader can still enter/leave the section smoothly.
  useEffect(() => {
    if (!stageFits || count < 2) return;

    const MIN_LOCK_MS = 650;
    const QUIET_MS = 200;
    const CENTER_EPS = 12;
    let locked = false;
    let lockStart = 0;
    let unlockTimer = 0;

    const scheduleUnlock = () => {
      window.clearTimeout(unlockTimer);
      const elapsed = performance.now() - lockStart;
      const delay = Math.max(QUIET_MS, MIN_LOCK_MS - elapsed);
      unlockTimer = window.setTimeout(() => {
        locked = false;
      }, delay);
    };

    const swallowWheel = (event: WheelEvent) => {
      // Lenis checks this flag on its own wheel listener; native preventDefault
      // alone does not stop its virtual-scroll inertia.
      (event as WheelEvent & { lenisStopPropagation?: boolean }).lenisStopPropagation = true;
      event.preventDefault();
      event.stopPropagation();
    };

    const onWheel = (event: WheelEvent) => {
      if (event.ctrlKey) return;
      if (event.deltaY === 0 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;

      const firstCell = cellRefs.current[0];
      if (!firstCell) return;
      const vh = window.innerHeight;
      const cardRect = firstCell.getBoundingClientRect();
      const overlap = Math.max(0, Math.min(cardRect.bottom, vh) - Math.max(cardRect.top, 0));
      // Only take over once a review card is meaningfully on screen;
      // otherwise let the page scroll normally into/out of the section.
      if (overlap < Math.min(cardRect.height, vh) * 0.25) return;

      if (locked) {
        // Swallow the rest of this gesture so Lenis/native momentum cannot
        // skip additional slides mid-transition.
        swallowWheel(event);
        scheduleUnlock();
        return;
      }

      const centers = stepRefs.current
        .map((step) => {
          if (!step) return null;
          const rect = step.getBoundingClientRect();
          return rect.top + window.scrollY + rect.height / 2 - vh / 2;
        })
        .filter((center): center is number => center !== null);
      if (centers.length === 0) return;

      const scrollY = window.scrollY;
      let targetIndex = -1;
      if (event.deltaY > 0) {
        targetIndex = centers.findIndex((center) => center > scrollY + CENTER_EPS);
      } else {
        for (let i = centers.length - 1; i >= 0; i--) {
          if (centers[i] < scrollY - CENTER_EPS) {
            targetIndex = i;
            break;
          }
        }
      }
      // No next/previous slide in this direction: let the page leave the
      // carousel naturally (e.g. last review → Contact, first → Experience).
      if (targetIndex < 0) return;

      swallowWheel(event);
      locked = true;
      lockStart = performance.now();
      scheduleUnlock();
      handleSelect(targetIndex, false);
    };

    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => {
      window.removeEventListener("wheel", onWheel, { capture: true });
      window.clearTimeout(unlockTimer);
    };
  }, [count, handleSelect, stageFits]);

  return (
    <Section
      ref={ref}
      sectionConfig={reviewSectionConfig}
      isReversed
      stickyHeader
      extraClass="review-section"
      headerAside={
        <ReviewerRail
          reviews={reviews}
          activeIndex={activeIndex}
          theme={theme}
          onSelect={handleSelect}
        />
      }
    >
      <h3 className="reviews-intro">
        <MessageSquareQuote /> What do others say?
      </h3>
      <div
        className={clsx("reviews-grid", stageFits && "reviews-grid--staged")}
        style={{ "--review-count": count } as CSSProperties}
      >
        <div className="reviews-stage">
          {reviews.map((review, i) => {
            const isActive = i === activeIndex;
            return (
              <div
                key={review.reviewer.name}
                ref={(node) => {
                  cellRefs.current[i] = node;
                }}
                id={`review-${i + 1}`}
                className={clsx(
                  "reviews-grid__cell",
                  isActive ? "is-active" : i < activeIndex ? "is-past" : "is-upcoming"
                )}
                data-review-index={i}
                data-accent-slot={normalizeAccentSlot(i)}
                style={accentStyle(accentHex(theme, i))}
              >
                <div className="review-card-reveal">
                  <MotionDiv variants={zoomIn} delay={i * 0.12}>
                    <div className="review-card-lift">
                      <ReviewCard review={review} />
                    </div>
                  </MotionDiv>
                </div>
              </div>
            );
          })}
        </div>
        <div className="reviews-steps" aria-hidden="true">
          {reviews.map((_, i) => (
            <div
              key={i}
              ref={(node) => {
                stepRefs.current[i] = node;
              }}
              className="reviews-step"
              data-review-step={i}
            />
          ))}
        </div>
      </div>
    </Section>
  );
});

ReviewSection.displayName = "ReviewSection";

export default ReviewSection;

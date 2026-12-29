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
  const cellRefs = useRef<Array<HTMLDivElement | null>>([]);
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

  // The review card that contains the viewport reading line. Using
  // containment (not nearest-centre) keeps short cards and the first/last
  // cards highlighted for their whole travel, even though the reviews have
  // very different heights. In a gap between cards, keep the previous state.
  const pickActiveIndex = useCallback((): number | null => {
    const readingLine = window.innerHeight * 0.5;
    const cells = cellRefs.current;
    let containing: number | null = null;

    cells.forEach((cell, index) => {
      if (!cell) return;
      const rect = cell.getBoundingClientRect();
      if (rect.top <= readingLine && rect.bottom > readingLine) containing = index;
    });
    if (containing !== null) return containing;

    // Clamp at the section edges so scrolling up/down past the first or last
    // card keeps that edge review highlighted instead of waiting until its
    // centre reaches the reading line.
    const firstCell = cells[0];
    const lastCell = cells[cells.length - 1];
    if (firstCell && readingLine < firstCell.getBoundingClientRect().top) return 0;
    if (lastCell && readingLine >= lastCell.getBoundingClientRect().bottom) return cells.length - 1;
    return null;
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const cells = cellRefs.current.filter((cell): cell is HTMLDivElement => cell !== null);
    if (cells.length === 0) return;

    const updateFromLayout = () => {
      if (performance.now() < lockUntilRef.current) return;
      const next = pickActiveIndex();
      if (next !== null) setActiveIndex(next);
    };

    const observer = new IntersectionObserver(updateFromLayout, {
      rootMargin: ACTIVE_MARGIN,
      threshold: 0,
    });
    cells.forEach((cell) => observer.observe(cell));

    updateFromLayout();
    return () => observer.disconnect();
  }, [count, pickActiveIndex]);

  const handleSelect = useCallback(
    (index: number) => {
      const cell = cellRefs.current[index];
      if (!cell) return;

      setActiveIndex(index);
      playSound("select");

      lockUntilRef.current = performance.now() + RAIL_SCROLL_LOCK_MS;
      if (lockTimeoutRef.current !== null) window.clearTimeout(lockTimeoutRef.current);
      lockTimeoutRef.current = window.setTimeout(() => {
        lockTimeoutRef.current = null;
        const next = pickActiveIndex();
        if (next !== null) setActiveIndex(next);
      }, RAIL_SCROLL_LOCK_MS);

      scrollToElementCentered(cell);
    },
    [pickActiveIndex]
  );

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
      <div className="reviews-grid">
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
    </Section>
  );
});

ReviewSection.displayName = "ReviewSection";

export default ReviewSection;

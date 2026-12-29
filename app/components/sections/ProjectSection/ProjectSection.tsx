"use client";

import React, { forwardRef, useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import clsx from "clsx";

import Button from "../../Button/Button";
import Section from "../../Section/Section";
import SectionConfig from "../../../config/SectionConfig";
import { getIcon } from "../../icons/Icons";
import type { CSSProperties } from "react";
import { useIsDarkMode } from "../../Menu/useIsDarkMode";
import { accentHex, normalizeAccentSlot } from "../../scene/scenePalette";
import { setActiveProjectIndex } from "../../scene/sceneState";
import { playSound } from "@/lib/sound";
import { scrollToElementCentered } from "@/lib/scrollToSection";
import Projects from "@/app/config/ProjectsConfig";
import "./ProjectSection.scss";

const projectSectionConfig = SectionConfig.find((section) => section.key === "projects")!;

/**
 * Projects as a scrollytelling "sticky figure + normal-scroll steps":
 *
 *   Desktop, no reduced-motion preference:
 *     left  = sticky visual stage (active project's cover + chapter rail),
 *     right = normal-scrolling project rows (one project per beat).
 *     There is NO pinning per project and NO wheel/touch interception — the
 *     section is only as tall as its content, so a quick flick passes straight
 *     through to About/Experience.
 *
 *   Mobile / reduced motion / no JS:
 *     the grid stacks into self-contained cards with their own cover, title,
 *     description and links. The stage is hidden in that layout, which is the
 *     static "illustrated article" fallback recommended for scrollytelling.
 *
 * The active row is the one nearest the viewport's reading line (50%), found
 * with an IntersectionObserver over a narrow centre band (never a scroll
 * listener). Selecting a chapter rail control scrolls that row to centre via
 * the shared Lenis-aware helper. The active index is also published to the
 * WebGL scene store so the background accent + flying object react to the
 * active project.
 */

const ACTIVE_BAND = "-45% 0px -45% 0px";
// How long to ignore observer updates while a rail click's smooth scroll
// travels across intermediate rows. After it expires we re-derive the active
// row from layout, so an interrupted scroll cannot leave the stage stale.
const RAIL_SCROLL_LOCK_MS = 1000;
// Fallback media box ratio when a project omits `coverAspectRatio`.
const DEFAULT_COVER_ASPECT_RATIO = 4 / 3;

function coverStyle(project: (typeof Projects)[number]): CSSProperties {
  const raw = project.coverAspectRatio;
  const ratio = raw && Number.isFinite(raw) && raw > 0 ? raw : DEFAULT_COVER_ASPECT_RATIO;
  return {
    "--project-cover-ratio": ratio,
  } as CSSProperties;
}

function accentStyle(theme: "light" | "dark", index: number): CSSProperties {
  return {
    "--project-accent": accentHex(theme, index),
  } as CSSProperties;
}

const ProjectSection = forwardRef<HTMLDivElement>((_, ref) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const rowRefs = useRef<Array<HTMLLIElement | null>>([]);
  const lockUntilRef = useRef(0);
  const lockTimeoutRef = useRef<number | null>(null);
  const isDark = useIsDarkMode();
  const theme = isDark ? "dark" : "light";
  const count = Projects.length;

  // Publish the active project to the shared WebGL scene state.
  useEffect(() => {
    setActiveProjectIndex(activeIndex);
  }, [activeIndex]);

  useEffect(
    () => () => {
      if (lockTimeoutRef.current !== null) window.clearTimeout(lockTimeoutRef.current);
      lockTimeoutRef.current = null;
      setActiveProjectIndex(0);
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

  // Observe a narrow centre band; rows are contiguous and taller than the
  // band, so every crossing fires while at most one row owns the reading line.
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

    // Handle a page loaded/restored with Projects already mid-viewport.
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

  const activeProject = Projects[activeIndex];

  return (
    <Section ref={ref} sectionConfig={projectSectionConfig} extraClass="project-section">
      <div className="project-story" data-active-index={activeIndex}>
        <aside
          className="project-stage"
          style={{ ...coverStyle(activeProject), ...accentStyle(theme, activeIndex) }}
        >
          <div className="project-stage__frame glass-card">
            <div className="project-stage__media" aria-hidden="true">
              {Projects.map((project, index) => (
                <Image
                  key={project.name}
                  className={clsx("project-stage__image", index === activeIndex && "is-active")}
                  src={project.coverImage}
                  alt=""
                  fill
                  sizes="(min-width: 1024px) 42vw, 100vw"
                />
              ))}
              <span className="project-stage__scrim" aria-hidden="true" />
              <div className="project-stage__caption">
                <span className="project-stage__count">
                  {String(activeIndex + 1).padStart(2, "0")}
                  <span aria-hidden="true"> / </span>
                  {String(count).padStart(2, "0")}
                </span>
                <span className="project-stage__caption-name">
                  {activeProject.icon}
                  <span>{activeProject.name}</span>
                </span>
              </div>
            </div>
          </div>

          <div className="project-stage__controls">
            <span className="project-stage__hint" aria-hidden="true">
              Scroll to explore
            </span>
            <div className="project-stage__rail" role="group" aria-label="Project chapters">
              {Projects.map((project, index) => {
                const isActive = index === activeIndex;
                return (
                  <button
                    key={project.name}
                    type="button"
                    className={clsx("project-stage__dot", isActive && "is-active")}
                    style={accentStyle(theme, index)}
                    data-accent-slot={normalizeAccentSlot(index)}
                    aria-label={`Scroll to ${project.name}`}
                    aria-current={isActive ? "true" : undefined}
                    onClick={() => handleSelect(index)}
                  >
                    <span className="project-stage__dot-bar" aria-hidden="true" />
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        <ol className="project-list">
          {Projects.map((project, index) => {
            const isActive = index === activeIndex;
            return (
              <li
                key={project.name}
                ref={(node) => {
                  rowRefs.current[index] = node;
                }}
                id={`project-${index + 1}`}
                className={clsx("project-row", isActive && "is-active")}
                data-project-index={index}
                data-accent-slot={normalizeAccentSlot(index)}
                style={accentStyle(theme, index)}
              >
                <article
                  className="project-row__article"
                  aria-labelledby={`project-title-${index}`}
                >
                  <div className="project-row__media" style={coverStyle(project)}>
                    <Image
                      className="project-row__image"
                      src={project.coverImage}
                      alt={`${project.name} cover`}
                      fill
                      sizes="(min-width: 768px) 640px, 100vw"
                    />
                  </div>

                  <header className="project-row__header">
                    <span className="project-row__number" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <div className="project-row__heading">
                      <h3 id={`project-title-${index}`} className="project-row__title">
                        <span className="project-row__icon" aria-hidden="true">
                          {project.icon}
                        </span>
                        <span>{project.name}</span>
                      </h3>
                      <p className="project-row__meta">
                        {getIcon("schedule", "project-row__meta-icon")}
                        <span>{project.duration}</span>
                      </p>
                    </div>
                  </header>

                  <p className="project-row__description">{project.description}</p>

                  {project.links.length > 0 && (
                    <div className="project-row__links">
                      {project.links.map((link, linkIndex) => (
                        <Button
                          key={`${project.name}-${linkIndex}-${link.link}`}
                          href={link.link}
                          external
                          variant="secondary"
                          icon={link.icon}
                          className="project-row__link"
                        >
                          {link.tooltip}
                        </Button>
                      ))}
                    </div>
                  )}
                </article>
              </li>
            );
          })}
        </ol>
      </div>
    </Section>
  );
});

ProjectSection.displayName = "ProjectSection";

export default ProjectSection;

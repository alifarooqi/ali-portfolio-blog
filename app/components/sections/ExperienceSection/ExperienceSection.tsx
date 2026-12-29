import React, { forwardRef } from "react";
import Section from "../../Section/Section";
import SectionConfig from "../../../config/SectionConfig";
import ExperienceConfig from "../../../config/ExperienceConfig";
import MotionDiv from "../../animaiton/MotionDiv";
import { slideInLeft, slideInRight } from "../../animaiton/presets";
import { getIcon, getIconLabel } from "../../icons/Icons";
import { TiltCard } from "../../TiltCard/TiltCard";
import "./ExperienceSection.scss";

const experienceSectionConfig = SectionConfig.find((section) => section.key === "experience")!;

/**
 * Work-history timeline. Single left rail at every breakpoint — rail + dots
 * on the left, cards stacked vertically to the right. Each row owns a
 * measured rail segment (`__segment`) from its dot to the next row's dot,
 * carrying the scroll-scrubbed fill and playhead while its card sits inside
 * a dedicated `.experience-timeline__stage` host for the CSS scroll-driven
 * 3D arrival (`scroll-effects.scss`). The rail layer lives outside
 * `MotionDiv` so the entrance transform only moves the card, leaving the
 * segment timeline, `MotionDiv`'s entrance, and `TiltCard`'s cursor tilt
 * completely decoupled. Entry data lives in ExperienceConfig.
 */
const ExperienceSection = forwardRef<HTMLDivElement>((_, ref) => (
  <Section ref={ref} sectionConfig={experienceSectionConfig} extraClass="experience-section">
    <div className="experience-timeline">
      {ExperienceConfig.map((entry, i) => (
        <div
          // Index disambiguates same-org entries (promotions, dual titles).
          key={`${entry.org}-${entry.period}-${i}`}
          className="experience-timeline__item"
        >
          <span className="experience-timeline__segment" aria-hidden="true">
            {i === 0 && (
              <span className="experience-timeline__dot experience-timeline__dot--lead" />
            )}
            <span className="experience-timeline__rail-fill" />
            <span className="experience-timeline__marker" />
            {i < ExperienceConfig.length - 1 && (
              <span className="experience-timeline__dot experience-timeline__dot--end" />
            )}
          </span>
          <MotionDiv
            variants={i % 2 === 0 ? slideInLeft : slideInRight}
            className="experience-timeline__entry"
            delay={i * 0.1}
          >
            <div className="experience-timeline__stage">
              <TiltCard className="tilt-card experience-timeline__card glass-card">
                <span className="experience-timeline__period">
                  {entry.period} · {entry.type}
                </span>
                <h3 className="experience-timeline__role">{entry.role}</h3>
                <p className="experience-timeline__org">
                  {entry.org} · {entry.location}
                </p>
                <p className="experience-timeline__description">{entry.description}</p>
                {entry.tech.length > 0 && (
                  <ul className="experience-timeline__tech">
                    {entry.tech.map((key) => (
                      <li key={key} className="experience-timeline__chip pill">
                        {getIcon(key)}
                        <span>{getIconLabel(key)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </TiltCard>
            </div>
          </MotionDiv>
        </div>
      ))}
    </div>
  </Section>
));

ExperienceSection.displayName = "ExperienceSection";

export default ExperienceSection;

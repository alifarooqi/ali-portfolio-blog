"use client";

import React, { ReactNode, useRef } from "react";
import { motion, useInView, Variants } from "motion/react";

interface MotionDivProps {
  children: ReactNode;
  variants: Variants;
  delay?: number;
  duration?: number;
  className?: string;
}

export default function MotionDiv({
  children,
  variants,
  delay = 0,
  duration = 0.6,
  className = "",
}: MotionDivProps) {
  const ref = useRef(null);
  // Trigger when any of the wrapper enters the top 85% of the viewport —
  // never by a fraction of its own height. A tall wrapper (e.g. the Projects
  // section-content with many projects) can be taller than the viewport, so
  // `amount: 0.2` would require more visible pixels than fit on screen and
  // the content would stay at opacity 0 forever.
  const isInView = useInView(ref, { margin: "0px 0px -15% 0px", once: true });

  return (
    <motion.div
      ref={ref}
      className={className}
      initial="hidden"
      animate={isInView ? "visible" : "hidden"}
      variants={variants}
      transition={{ duration, delay }}
      style={{ willChange: "transform, opacity" }}
    >
      {children}
    </motion.div>
  );
}

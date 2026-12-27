import React, { ReactNode } from "react";
import "./template.scss";

// Next.js template.tsx remounts on every navigation (unlike layout.tsx which
// persists), so a CSS entrance animation on the wrapper replays each time
// without JavaScript, keys, or AnimatePresence.
//
// The wrapper is rendered identically on the server and during hydration.
// The previous implementation conditionally returned <motion.div> only after
// hydration (useCursorMotionGate returns false during SSR/hydration), which
// replaced every section in <main> at hydration time — detaching DOM nodes
// mid-interaction and causing a visible fade restart. The CSS gate below
// matches that gate's fine-pointer + no-reduced-motion behaviour with no DOM
// swap and no animation work for users who prefer reduced motion.
export default function Template({ children }: { children: ReactNode }) {
  return <div className="page-entrance">{children}</div>;
}

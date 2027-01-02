import type { Metadata } from "next";
import PolyLab from "./PolyLab";

export const metadata: Metadata = {
  title: "Glassmorphic Poly — Concept Lab",
  description:
    "Interactive lab for Concept 1: Glassmorphic Poly, an animated glassmorphic portfolio mascot with idle, thinking, success and minimized states.",
  robots: { index: false, follow: false },
};

export default function PolyLabPage() {
  return <PolyLab />;
}

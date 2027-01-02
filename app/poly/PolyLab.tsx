"use client";

import { useState } from "react";
import { GlassmorphicPoly, usePolyMachine, usePrefersReducedMotion } from "@/app/components/glassmorphic-poly/GlassmorphicPoly";
import type { PolyState } from "@/app/components/glassmorphic-poly/polyMachine";
import "./PolyLab.scss";

const SIZES = [40, 48, 64, 96, 128];

const STATE_COPY: Record<PolyState, { title: string; body: string }> = {
  idle: {
    title: "Idle",
    body: "Slow breath, drifting gaze, occasional blink. Orbits coast and the cage pulses softly.",
  },
  thinking: {
    title: "Thinking",
    body: "Eyes glance up-right, one brow lifts, mouth rounds into a small “o”; orbits and signals speed up.",
  },
  success: {
    title: "Success",
    body: "Eyes fold into happy arcs, smile opens, orbits kick, and a one-shot spark burst leaves the core.",
  },
  minimized: {
    title: "Minimized",
    body: "Core and cage compress to a compact badge while the face and orbit read stay intact at 40px.",
  },
};

const FLOW: { label: string; state: PolyState; action: string }[] = [
  { label: "Idle", state: "idle", action: "RESET" },
  { label: "Thinking", state: "thinking", action: "PROMPT" },
  { label: "Success", state: "success", action: "SUCCEED" },
  { label: "Minimized", state: "minimized", action: "MINIMIZE" },
];

export default function PolyLab() {
  const poly = usePolyMachine("idle");
  const reducedMotion = usePrefersReducedMotion();
  const [frozen, setFrozen] = useState(false);
  const [stripKey, setStripKey] = useState(0);

  const applyState = (action: string) => {
    if (action === "RESET") poly.send("RESET");
    else if (action === "PROMPT") poly.send("PROMPT");
    else if (action === "SUCCEED") poly.send("SUCCEED");
    else if (action === "MINIMIZE") poly.send("MINIMIZE");
  };

  const toggleMinimized = () => {
    if (poly.state === "minimized") poly.send("RESTORE");
    else poly.send("MINIMIZE");
  };

  const activeCopy = STATE_COPY[poly.state];

  return (
    <main className="polylab">
      <header className="polylab__header">
        <p className="polylab__eyebrow">Concept 1 · Component lab</p>
        <h1 className="polylab__title">Glassmorphic Poly</h1>
        <p className="polylab__lede">
          A self-illuminated glass icosahedron with eyes, brows and a smile painted onto its front
          hemisphere, wrapped in a clean node cage and two tapered orbital trajectories.
        </p>
      </header>

      <section className="polylab__hero" aria-label="Interactive Poly preview">
        <div className={`polylab__stage polylab__stage--${poly.state}`}>
          <div className="polylab__stage-inner">
            <GlassmorphicPoly
              key="hero-poly"
              size={420}
              state={poly.state}
              theme="dark"
              backdrop
              paused={frozen || reducedMotion}
            />
          </div>
          <span className="polylab__phase" data-testid="poly-state">
            state: <strong>{poly.state}</strong>
            <span className="polylab__phase-sep">/</span>
            rev {poly.revision}
          </span>
        </div>

        <div className="polylab__controls">
          <div className="polylab__panel">
            <h2 className="polylab__panel-title">State machine</h2>
            <div className="polylab__states" role="group" aria-label="Poly animation states">
              {FLOW.map(({ label, state, action }) => (
                <button
                  key={state}
                  type="button"
                  className={`polylab__state-btn${poly.state === state ? " is-active" : ""}`}
                  aria-pressed={poly.state === state}
                  onClick={() => applyState(action)}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="polylab__copy" aria-live="polite">
              <h3>{activeCopy.title}</h3>
              <p>{activeCopy.body}</p>
            </div>
            <div className="polylab__toggles">
              <button
                type="button"
                className="polylab__ghost-btn"
                onClick={toggleMinimized}
                disabled={poly.state === "success"}
              >
                {poly.state === "minimized" ? `Restore → ${poly.restoreTo}` : "Minimize"}
              </button>
              <button
                type="button"
                className={`polylab__ghost-btn${frozen ? " is-active" : ""}`}
                aria-pressed={frozen}
                onClick={() => setFrozen((value) => !value)}
              >
                {frozen ? "Resume motion" : "Freeze static pose"}
              </button>
            </div>
            <p className="polylab__hint">
              {reducedMotion
                ? "Reduced motion is on for this device: every Poly on this page is showing its static canonical pose."
                : "Move your pointer over the stage: Poly's eyes, brows and face turn toward it while idle."}
            </p>
          </div>

          <div className="polylab__panel polylab__panel--meta">
            <h2 className="polylab__panel-title">Transition contract</h2>
            <dl className="polylab__meta">
              <div>
                <dt>idle → thinking</dt>
                <dd>PROMPT</dd>
              </div>
              <div>
                <dt>thinking → idle</dt>
                <dd>RESOLVE</dd>
              </div>
              <div>
                <dt>idle / thinking → success</dt>
                <dd>SUCCEED</dd>
              </div>
              <div>
                <dt>success → idle</dt>
                <dd>SETTLE</dd>
              </div>
              <div>
                <dt>any → minimized</dt>
                <dd>MINIMIZE</dd>
              </div>
              <div>
                <dt>minimized → previous</dt>
                <dd>RESTORE</dd>
              </div>
            </dl>
            <p className="polylab__hint">
              The success burst replays on every SUCCEED; MINIMIZE remembers whether it came from
              idle, thinking or success.
            </p>
          </div>
        </div>
      </section>

      <section className="polylab__strip-section" aria-label="Small-size legibility">
        <div className="polylab__strip-head">
          <div>
            <h2>Small-size legibility</h2>
            <p>Same artwork at 40, 48, 64, 96 and 128 px on the slate tile, in both themes.</p>
          </div>
          <button
            type="button"
            className="polylab__ghost-btn"
            onClick={() => setStripKey((value) => value + 1)}
          >
            Replay strip
          </button>
        </div>

        <div className="polylab__strip polylab__strip--dark" key={`dark-${stripKey}`}>
          <div className="polylab__strip-label">Slate tile · dark theme</div>
          <div className="polylab__strip-row">
            {SIZES.map((size) => (
              <figure key={size} className="polylab__sample">
                <GlassmorphicPoly size={size} defaultState="idle" theme="dark" backdrop />
                <figcaption>{size}px</figcaption>
              </figure>
            ))}
          </div>
          <div className="polylab__strip-row polylab__strip-row--transparent">
            <span className="polylab__strip-sublabel">Transparent on page</span>
            <GlassmorphicPoly
              size={48}
              defaultState="idle"
              theme="dark"
              key={`td48-${stripKey}`}
            />
            <GlassmorphicPoly
              size={64}
              defaultState="idle"
              theme="dark"
              key={`td64-${stripKey}`}
            />
            <span className="polylab__strip-divider" aria-hidden="true" />
            <span className="polylab__strip-sublabel">States at 64px</span>
            <GlassmorphicPoly
              size={64}
              defaultState="thinking"
              theme="dark"
              backdrop
              key={`tdt64-${stripKey}`}
            />
            <GlassmorphicPoly
              size={64}
              defaultState="success"
              theme="dark"
              backdrop
              key={`tds64-${stripKey}`}
            />
            <GlassmorphicPoly
              size={64}
              defaultState="minimized"
              theme="dark"
              backdrop
              key={`tdm64-${stripKey}`}
            />
          </div>
        </div>

        <div className="polylab__strip polylab__strip--light" key={`light-${stripKey}`}>
          <div className="polylab__strip-label">Paper tile · light theme</div>
          <div className="polylab__strip-row">
            {SIZES.map((size) => (
              <figure key={size} className="polylab__sample">
                <GlassmorphicPoly size={size} defaultState="idle" theme="light" backdrop />
                <figcaption>{size}px</figcaption>
              </figure>
            ))}
          </div>
          <div className="polylab__strip-row polylab__strip-row--transparent">
            <span className="polylab__strip-sublabel">Transparent on page</span>
            <GlassmorphicPoly
              size={48}
              defaultState="idle"
              theme="light"
              key={`tl48-${stripKey}`}
            />
            <GlassmorphicPoly
              size={64}
              defaultState="idle"
              theme="light"
              key={`tl64-${stripKey}`}
            />
            <span className="polylab__strip-divider" aria-hidden="true" />
            <span className="polylab__strip-sublabel">States at 64px</span>
            <GlassmorphicPoly
              size={64}
              defaultState="thinking"
              theme="light"
              backdrop
              key={`tlt64-${stripKey}`}
            />
            <GlassmorphicPoly
              size={64}
              defaultState="success"
              theme="light"
              backdrop
              key={`tls64-${stripKey}`}
            />
            <GlassmorphicPoly
              size={64}
              defaultState="minimized"
              theme="light"
              backdrop
              key={`tlm64-${stripKey}`}
            />
          </div>
        </div>
      </section>

      <footer className="polylab__footer">
        <code>
          {'<GlassmorphicPoly size={64} state="thinking" theme="dark" backdrop />'}
        </code>
      </footer>
    </main>
  );
}

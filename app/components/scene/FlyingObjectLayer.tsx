"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";
import type * as ThreeTypes from "three";
import { clamp, computeFlight, computeRoamPose, getFlightWindows, type FlightPhase } from "./flyPath";
import { accentHex, SCENE_PALETTE, hexToRgb, type Rgb, type ScenePalette } from "./scenePalette";
import { getActiveProjectIndex, resetSceneVisual, sceneVisual } from "./sceneState";
import "./FlyingObjectLayer.scss";

/**
 * Desktop-only flying "neural core" rendered with Three.js.
 *
 * A faceted low-poly core sits inside a sparse icosahedral synapse cage
 * (glowing nodes + hairline links with travelling pulses), circled by two
 * broken signal arcs with end tips. It has big cartoon eyes and brows (Clippy
 * style) that blink and follow the cursor. Active-project accents colour the
 * core rim, cage nodes/edges, arcs, halo and the background constellation's
 * accent. The object travels hero → Projects dock → then stays around as a
 * little companion, hopping left/right between gutter perches and
 * backflipping across the page while you scroll. Trajectory math lives in
 * `flyPath.ts`.
 *
 * Progressive enhancement:
 *   - Mounts only on fine-pointer, ≥1024px viewports with no reduced-motion
 *     preference (mirrors the CSS gate for the Projects sticky stage).
 *   - `three` is imported dynamically after idle so it never competes with
 *     the hero LCP image or hydration.
 *   - Purely decorative: fixed, aria-hidden, pointer-events:none, sits above
 *     the page content (z-index 30) and below menu/nav/progress overlays.
 *   - A tiny shared store (sceneState) feeds its screen position + active
 *     project accent back into <ShaderBackground /> so both layers react
 *     together.
 *
 * Positions come from two zero-size DOM anchors:
 *   [data-fly-anchor="hero"]     — hero parking spot
 *   [data-fly-anchor="projects"] — fixed top-left corner of the fixed layer;
 *                                   the core parks just inside this corner
 *                                   (upper reading half), scaled to clear the
 *                                   project cover stage
 */

const SCENE_GATE_QUERY =
  "(min-width: 1024px) and (pointer: fine) and (prefers-reduced-motion: no-preference)";

function subscribeGate(callback: () => void) {
  const mql = window.matchMedia(SCENE_GATE_QUERY);
  mql.addEventListener("change", callback);
  return () => mql.removeEventListener("change", callback);
}

function getGateSnapshot() {
  return window.matchMedia(SCENE_GATE_QUERY).matches;
}

function getGateServerSnapshot() {
  // SSR + hydration render nothing; the store updates to the real snapshot
  // right after hydration, so no server/client markup mismatch.
  return false;
}

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
  cancelIdleCallback?: (id: number) => void;
};

function scheduleIdle(callback: () => void): () => void {
  const w = window as IdleWindow;
  if (typeof w.requestIdleCallback === "function" && typeof w.cancelIdleCallback === "function") {
    // Short timeout: the shader's RAF loop keeps the main thread "busy"
    // enough that a longer idle timeout would delay the object past the first
    // scroll. The hero LCP has already painted well before this.
    const id = w.requestIdleCallback(callback, { timeout: 600 });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(callback, 120);
  return () => window.clearTimeout(id);
}

const CORE_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec3 vObjPosition;

  void main() {
    vObjPosition = position;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewPosition = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

// Faceted, low-poly synaptic core. Flat face normals come from the
// non-indexed geometry; color follows the shared light/dark scene palette and
// picks up the active project's accent in bands + fresnel rim.
const CORE_FRAGMENT = /* glsl */ `
  uniform vec3 uBase;
  uniform vec3 uHighlight;
  uniform vec3 uRim;
  uniform vec3 uAccent;
  uniform float uTime;
  uniform float uAccentMix;

  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec3 vObjPosition;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewPosition);
    vec3 key = normalize(vec3(-0.45, 0.72, 0.62));
    vec3 fill = normalize(vec3(0.68, -0.22, 0.52));

    float diff = max(dot(N, key), 0.0);
    float bounce = max(dot(N, fill), 0.0);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);

    // Slow-moving bands + a few synapse-like veins across the body so the
    // accent reads as a material shift, not a hard color swap.
    float band = 0.5 + 0.5 * sin(vObjPosition.y * 7.0 + vObjPosition.x * 3.4 + uTime * 0.22);
    float vein = pow(
      0.5 + 0.5 * sin(vObjPosition.x * 6.2 + vObjPosition.z * 7.1 - uTime * 0.55),
      8.0
    );
    vec3 base = mix(uBase, uHighlight, clamp(diff * 0.82 + bounce * 0.18, 0.0, 1.0));
    base = mix(base, uAccent, mix(0.07, 0.26, band) * uAccentMix);

    vec3 col = base + uRim * fres * 0.5 + uAccent * fres * (0.36 + 0.22 * vein);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

// Synapse links: per-edge phase + a pulse that races along vT from node to node.
const EDGE_VERTEX = /* glsl */ `
  attribute float aT;
  attribute float aPhase;

  varying float vT;
  varying float vPhase;

  void main() {
    vT = aT;
    vPhase = aPhase;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const EDGE_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uGlow;
  uniform float uTime;
  uniform float uOpacity;

  varying float vT;
  varying float vPhase;

  void main() {
    float flow = fract(vT - uTime * 0.38 + vPhase);
    float pulse =
      smoothstep(0.64, 0.89, flow) * (1.0 - smoothstep(0.89, 1.0, flow));
    vec3 col = mix(uColor, uGlow, clamp(0.16 + pulse, 0.0, 1.0));
    float alpha = (0.36 + 0.9 * pulse) * uOpacity;
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

// Synapse nodes: soft glowing points, size in framebuffer pixels.
const NODE_VERTEX = /* glsl */ `
  attribute float aPhase;

  uniform float uPointSize;
  uniform float uTime;

  varying float vTwinkle;

  void main() {
    vTwinkle = 0.58 + 0.42 * sin(uTime * 1.05 + aPhase * 6.28318);
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = uPointSize * (0.62 + 0.55 * vTwinkle);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const NODE_FRAGMENT = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uGlow;
  uniform float uOpacity;

  varying float vTwinkle;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    float core = smoothstep(0.5, 0.0, d);
    float halo = pow(smoothstep(1.0, 0.0, d), 2.6);
    vec3 col = mix(uGlow, uCore, core);
    float alpha = (core * 0.95 + halo * 0.34) * uOpacity * (0.72 + 0.28 * vTwinkle);
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

const ARC_VERTEX = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vViewPosition = -mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const ARC_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uGlow;
  uniform float uTime;
  uniform float uOpacity;

  varying vec3 vNormal;
  varying vec3 vViewPosition;
  varying vec2 vUv;

  void main() {
    vec3 N = normalize(vNormal);
    vec3 V = normalize(vViewPosition);
    float fres = pow(1.0 - abs(dot(N, V)), 1.6);
    // Signal glint travelling along the arc (uv.x follows the arc).
    float glint = pow(0.5 + 0.5 * sin(vUv.x * 6.28318 + uTime * 0.55), 10.0);
    vec3 col = mix(uColor, uGlow, clamp(fres * 0.5 + glint * 0.9, 0.0, 1.0));
    gl_FragColor = vec4(col, uOpacity);
    #include <colorspace_fragment>
  }
`;

const HALO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const HALO_FRAGMENT = /* glsl */ `
  uniform vec3 uGlow;
  uniform float uOpacity;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float d = clamp(length(p), 0.0, 1.0);
    float a = pow(1.0 - d, 2.4);
    gl_FragColor = vec4(uGlow, a * uOpacity);
    #include <colorspace_fragment>
  }
`;

// Magic poof particles: soft expanding smoke puffs and additive sparkles.
// Each burst is a unit-direction point cloud expanded in the vertex shader
// by a single `uProgress` uniform, so triggering is cheap and continuous.
const PUFF_VERTEX = /* glsl */ `
  attribute float aSeed;
  uniform float uProgress;
  uniform float uPointSize;
  uniform float uSpread;
  varying float vFade;

  void main() {
    float p = clamp(uProgress, 0.0, 1.0);
    float grow = 1.0 - pow(1.0 - p, 2.2);
    vec3 dir = normalize(position + vec3(0.0, 0.0001, 0.0));
    float radius = (0.35 + 0.65 * aSeed) * uSpread * grow;
    vec3 pos = dir * radius;
    pos.y += grow * uSpread * (0.2 + 0.3 * aSeed);
    vec4 mv = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = uPointSize * (0.4 + 0.75 * aSeed) * (0.45 + 0.9 * grow);
    vFade = (1.0 - p) * (0.55 + 0.45 * aSeed);
    gl_Position = projectionMatrix * mv;
  }
`;

const PUFF_FRAGMENT = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  varying float vFade;

  void main() {
    vec2 p = gl_PointCoord - 0.5;
    float d = length(p) * 2.0;
    float soft = pow(smoothstep(1.0, 0.05, d), 1.6);
    gl_FragColor = vec4(uColor, soft * vFade * uOpacity);
    #include <colorspace_fragment>
  }
`;

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp((value - edge0) / Math.max(0.0001, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fract(value: number): number {
  return value - Math.floor(value);
}

export default function FlyingObjectLayer() {
  const enabled = useSyncExternalStore(subscribeGate, getGateSnapshot, getGateServerSnapshot);
  const layerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!enabled) return;
    const layer = layerRef.current;
    const canvas = canvasRef.current;
    if (!layer || !canvas) return;

    let disposed = false;
    let cleanup: (() => void) | undefined;

    const boot = async () => {
      const THREE = await import("three");
      if (disposed) return;

      const heroAnchor = document.querySelector<HTMLElement>('[data-fly-anchor="hero"]');
      const stageDock = document.querySelector<HTMLElement>('[data-fly-anchor="projects"]');
      const projectsSection = document.getElementById("projects");
      const stageElement = document.querySelector<HTMLElement>(".project-stage");
      if (!heroAnchor || !stageDock || !projectsSection) return;
      // Keep the parked core inside the viewport and clear of the stage.
      const OBJECT_EDGE_MARGIN = 12;

      let gl: WebGL2RenderingContext | null = null;
      try {
        gl = canvas.getContext("webgl2", {
          alpha: true,
          antialias: true,
          powerPreference: "default",
        });
      } catch {
        gl = null;
      }
      // Three r163+ is WebGL2-only. Probe/create the context ourselves so an
      // unsupported browser bails silently instead of letting WebGLRenderer
      // log a console error before throwing.
      if (!gl) return;

      let renderer: ThreeTypes.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({ canvas, context: gl });
      } catch {
        // WebGL unavailable — the page is complete without this decorative layer.
        return;
      }

      renderer.setClearColor(0x000000, 0);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.autoClear = false;

      const scene = new THREE.Scene();
      const haloScene = new THREE.Scene();
      // Root group holds core, cage and arcs so the whole object shares the
      // pointer parallax + flight scale.
      const root = new THREE.Group();
      scene.add(root);
      const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1000, 1000);
      camera.position.z = 10;

      const paletteFor = (isDark: boolean): ScenePalette =>
        isDark ? SCENE_PALETTE.dark : SCENE_PALETTE.light;
      const initialTheme = document.documentElement.classList.contains("dark") ? "dark" : "light";
      let palette = paletteFor(initialTheme === "dark");
      // Shared accent wheel: project 0 sits on the brand blue.
      const initialAccent = accentHex(initialTheme, 0);
      const accentRgb: Rgb = hexToRgb(initialAccent);

      const currentAccent = new THREE.Color(initialAccent);
      const targetAccent = new THREE.Color(initialAccent);

      // --- Geometries + materials
      const geometries: ThreeTypes.BufferGeometry[] = [];
      const materials: ThreeTypes.Material[] = [];

      // Core: faceted low-poly icosahedron with a gentle deterministic bump.
      const coreBase = new THREE.IcosahedronGeometry(0.7, 2);
      const coreGeo = coreBase.index ? coreBase.toNonIndexed() : coreBase;
      const corePos = coreGeo.attributes.position;
      const coreTmp = new THREE.Vector3();
      for (let i = 0; i < corePos.count; i++) {
        coreTmp.fromBufferAttribute(corePos, i);
        const bump =
          Math.sin(coreTmp.x * 4.4 + 0.7) * 0.5 +
          Math.sin(coreTmp.y * 6.1 + 1.9) * 0.3 +
          Math.sin(coreTmp.z * 5.3 + 2.6) * 0.2;
        const s = 1 + bump * 0.05;
        corePos.setXYZ(i, coreTmp.x * s, coreTmp.y * s, coreTmp.z * s);
      }
      corePos.needsUpdate = true;
      coreGeo.computeVertexNormals();
      geometries.push(coreGeo);

      const coreMat = new THREE.ShaderMaterial({
        uniforms: {
          uBase: { value: new THREE.Color(palette.objectBase) },
          uHighlight: { value: new THREE.Color(palette.objectHighlight) },
          uRim: { value: new THREE.Color(palette.objectRim) },
          uAccent: { value: currentAccent.clone() },
          uTime: { value: 0 },
          uAccentMix: { value: 1 },
        },
        vertexShader: CORE_VERTEX,
        fragmentShader: CORE_FRAGMENT,
      });
      materials.push(coreMat);
      const core = new THREE.Mesh(coreGeo, coreMat);

      // Icosahedral synapse cage: unique vertices (12 nodes) + unique
      // undirected edges (30 links), slightly jittered so it reads organic.
      const ico = new THREE.IcosahedronGeometry(1, 0);
      const icoPos = ico.attributes.position;
      const nodeIndex = new Map<string, number>();
      const baseNodes: ThreeTypes.Vector3[] = [];
      const edgeKeys = new Set<string>();
      const edgePairs: [number, number][] = [];

      for (let tri = 0; tri < icoPos.count; tri += 3) {
        const ids: number[] = [];
        for (let k = 0; k < 3; k++) {
          const vi = tri + k;
          const x = icoPos.getX(vi);
          const y = icoPos.getY(vi);
          const z = icoPos.getZ(vi);
          const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
          let index = nodeIndex.get(key);
          if (index === undefined) {
            index = baseNodes.length;
            nodeIndex.set(key, index);
            baseNodes.push(new THREE.Vector3(x, y, z).normalize());
          }
          ids.push(index);
        }
        for (const [a, b] of [
          [ids[0], ids[1]],
          [ids[1], ids[2]],
          [ids[2], ids[0]],
        ]) {
          const lo = Math.min(a, b);
          const hi = Math.max(a, b);
          const key = `${lo}-${hi}`;
          if (!edgeKeys.has(key)) {
            edgeKeys.add(key);
            edgePairs.push([lo, hi]);
          }
        }
      }
      ico.dispose();

      const cageNodes = baseNodes.map((node, i) => {
        const radial =
          1.24 * (1 + 0.055 * Math.sin(i * 2.37 + 0.8) + 0.03 * Math.cos(i * 1.41 + 0.2));
        return node
          .clone()
          .multiplyScalar(radial)
          .multiply(new THREE.Vector3(1.03, 0.98, 0.94));
      });

      const nodePositions = new Float32Array(cageNodes.length * 3);
      const nodePhases = new Float32Array(cageNodes.length);
      cageNodes.forEach((node, i) => {
        nodePositions[i * 3] = node.x;
        nodePositions[i * 3 + 1] = node.y;
        nodePositions[i * 3 + 2] = node.z;
        nodePhases[i] = fract(Math.sin(i * 12.9898 + 4.1414) * 43758.5453);
      });

      const nodeGeo = new THREE.BufferGeometry();
      nodeGeo.setAttribute("position", new THREE.BufferAttribute(nodePositions, 3));
      nodeGeo.setAttribute("aPhase", new THREE.BufferAttribute(nodePhases, 1));
      geometries.push(nodeGeo);

      const edgePositions = new Float32Array(edgePairs.length * 2 * 3);
      const edgeT = new Float32Array(edgePairs.length * 2);
      const edgePhases = new Float32Array(edgePairs.length * 2);
      edgePairs.forEach(([a, b], i) => {
        const pa = cageNodes[a];
        const pb = cageNodes[b];
        const base = i * 6;
        edgePositions[base] = pa.x;
        edgePositions[base + 1] = pa.y;
        edgePositions[base + 2] = pa.z;
        edgePositions[base + 3] = pb.x;
        edgePositions[base + 4] = pb.y;
        edgePositions[base + 5] = pb.z;
        edgeT[i * 2] = 0;
        edgeT[i * 2 + 1] = 1;
        const phase = fract(Math.sin(i * 3.17 + 1.3) * 43758.5453);
        edgePhases[i * 2] = phase;
        edgePhases[i * 2 + 1] = phase;
      });

      const edgeGeo = new THREE.BufferGeometry();
      edgeGeo.setAttribute("position", new THREE.BufferAttribute(edgePositions, 3));
      edgeGeo.setAttribute("aT", new THREE.BufferAttribute(edgeT, 1));
      edgeGeo.setAttribute("aPhase", new THREE.BufferAttribute(edgePhases, 1));
      geometries.push(edgeGeo);

      const edgeMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(palette.objectArc) },
          uGlow: { value: currentAccent.clone() },
          uTime: { value: 0 },
          uOpacity: { value: 0.72 },
        },
        vertexShader: EDGE_VERTEX,
        fragmentShader: EDGE_FRAGMENT,
        transparent: true,
        depthWrite: false,
      });
      materials.push(edgeMat);
      const edges = new THREE.LineSegments(edgeGeo, edgeMat);

      const nodeMat = new THREE.ShaderMaterial({
        uniforms: {
          uCore: { value: currentAccent.clone() },
          uGlow: { value: new THREE.Color(palette.objectHighlight) },
          uOpacity: { value: 0.95 },
          uPointSize: { value: 28 },
          uTime: { value: 0 },
        },
        vertexShader: NODE_VERTEX,
        fragmentShader: NODE_FRAGMENT,
        transparent: true,
        depthWrite: false,
      });
      materials.push(nodeMat);
      const nodes = new THREE.Points(nodeGeo, nodeMat);

      const cageGroup = new THREE.Group();
      cageGroup.add(edges, nodes);
      root.add(core, cageGroup);

      // Two broken signal arcs with glowing synapse tips replace the old
      // planet ring.
      const tipGeo = new THREE.OctahedronGeometry(0.075, 0);
      geometries.push(tipGeo);
      const tipMat = new THREE.MeshBasicMaterial({
        color: currentAccent.clone(),
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
        toneMapped: false,
      });
      materials.push(tipMat);

      const arcMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(palette.objectArc) },
          uGlow: { value: currentAccent.clone() },
          uTime: { value: 0 },
          uOpacity: { value: 0.88 },
        },
        vertexShader: ARC_VERTEX,
        fragmentShader: ARC_FRAGMENT,
        transparent: true,
        depthWrite: false,
      });
      materials.push(arcMat);

      const arcs: Array<{
        group: ThreeTypes.Group;
        baseRx: number;
        baseRy: number;
        baseRz: number;
        speed: number;
        poseTilt: number;
      }> = [];

      const makeArc = (
        radius: number,
        tube: number,
        arc: number,
        baseRx: number,
        baseRy: number,
        baseRz: number,
        speed: number,
        poseTilt: number
      ) => {
        const group = new THREE.Group();
        const arcGeo = new THREE.TorusGeometry(radius, tube, 6, arc > Math.PI ? 128 : 80, arc);
        geometries.push(arcGeo);
        group.add(new THREE.Mesh(arcGeo, arcMat));

        const tipStart = new THREE.Mesh(tipGeo, tipMat);
        tipStart.position.set(radius, 0, 0);
        const tipEnd = new THREE.Mesh(tipGeo, tipMat);
        tipEnd.position.set(Math.cos(arc) * radius, Math.sin(arc) * radius, 0);
        group.add(tipStart, tipEnd);

        group.rotation.set(baseRx, baseRy, baseRz);
        root.add(group);
        arcs.push({ group, baseRx, baseRy, baseRz, speed, poseTilt });
      };

      makeArc(1.62, 0.024, Math.PI * 1.3, 1.08, 0.15, -0.34, 0.22, 0.1);
      makeArc(1.79, 0.017, Math.PI * 0.78, 0.66, -0.62, 0.72, -0.16, -0.12);

      // Halo in its own scene so it always renders *behind* the object while
      // still blending normally on both light and dark backgrounds.
      const haloGeo = new THREE.PlaneGeometry(2, 2);
      const haloMat = new THREE.ShaderMaterial({
        uniforms: {
          uGlow: { value: currentAccent.clone() },
          uOpacity: { value: palette.objectHaloStrength },
        },
        vertexShader: HALO_VERTEX,
        fragmentShader: HALO_FRAGMENT,
        transparent: true,
        depthWrite: false,
        depthTest: false,
      });
      geometries.push(haloGeo);
      materials.push(haloMat);
      const halo = new THREE.Mesh(haloGeo, haloMat);
      haloScene.add(halo);

      // --- Cartoon face: big Clippy-like eyes and brows sitting in front of
      // the core. Unlit discs are drawn after the core/arcs so the expression
      // always reads cleanly; the whole face group is a child of root so it
      // spins and tumbles with the body during backflips.
      const eyeDiscGeo = new THREE.CircleGeometry(1, 32);
      const browGeo = new THREE.BoxGeometry(1, 1, 1);
      geometries.push(eyeDiscGeo, browGeo);

      const eyeOutlineMat = new THREE.MeshBasicMaterial({
        color: 0x0b1220,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      const eyeWhiteMat = new THREE.MeshBasicMaterial({
        color: 0xf8fbff,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      const eyePupilMat = new THREE.MeshBasicMaterial({
        color: 0x0b1220,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      const eyeGlintMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
        side: THREE.DoubleSide,
      });
      materials.push(eyeOutlineMat, eyeWhiteMat, eyePupilMat, eyeGlintMat);

      const face = new THREE.Group();
      face.position.set(0, 0.03, 0.78);
      root.add(face);

      const eyes: Array<{
        eye: ThreeTypes.Group;
        pupil: ThreeTypes.Group;
        brow: ThreeTypes.Mesh;
        side: -1 | 1;
        browBaseY: number;
        browBaseRot: number;
      }> = [];

      for (const side of [-1, 1] as const) {
        const eye = new THREE.Group();
        eye.position.set(side * 0.255, 0, 0);

        const outline = new THREE.Mesh(eyeDiscGeo, eyeOutlineMat);
        outline.scale.set(0.225, 0.255, 1);
        outline.renderOrder = 10;

        const white = new THREE.Mesh(eyeDiscGeo, eyeWhiteMat);
        white.scale.set(0.195, 0.225, 1);
        white.position.z = 0.01;
        white.renderOrder = 11;

        const pupil = new THREE.Group();
        pupil.position.z = 0.02;
        const pupilMesh = new THREE.Mesh(eyeDiscGeo, eyePupilMat);
        // Slightly larger pupils relative to the smaller whites keep the
        // expression bright and playful rather than staring.
        pupilMesh.scale.set(0.1, 0.112, 1);
        pupilMesh.renderOrder = 12;
        const glint = new THREE.Mesh(eyeDiscGeo, eyeGlintMat);
        glint.scale.set(0.03, 0.03, 1);
        glint.position.set(-0.031, 0.036, 0.01);
        glint.renderOrder = 13;
        const glintSmall = new THREE.Mesh(eyeDiscGeo, eyeGlintMat);
        glintSmall.scale.set(0.013, 0.013, 1);
        glintSmall.position.set(0.03, -0.028, 0.01);
        glintSmall.renderOrder = 13;
        pupil.add(pupilMesh, glint, glintSmall);

        eye.add(outline, white, pupil);
        face.add(eye);

        const brow = new THREE.Mesh(browGeo, eyeOutlineMat);
        brow.scale.set(0.18, 0.04, 0.02);
        const browBaseY = 0.32;
        const browBaseRot = side * 0.1;
        brow.position.set(side * 0.255, browBaseY, 0.02);
        brow.rotation.z = browBaseRot;
        brow.renderOrder = 14;
        face.add(brow);

        eyes.push({ eye, pupil, brow, side, browBaseY, browBaseRot });
      }

      // --- Magic wand shown briefly on each side-wrap leg. It floats beside
      // the core and waves; the star tip takes the active accent colour.
      const wandStickGeo = new THREE.CylinderGeometry(0.038, 0.052, 0.82, 8);
      const wandTipGeo = new THREE.OctahedronGeometry(0.16, 0);
      geometries.push(wandStickGeo, wandTipGeo);
      const wandStickMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(palette.objectArc),
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      const wandTipMat = new THREE.MeshBasicMaterial({
        color: currentAccent.clone(),
        transparent: true,
        opacity: 0,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      });
      materials.push(wandStickMat, wandTipMat);
      const wandGroup = new THREE.Group();
      wandGroup.position.set(0.92, 0.02, 0.72);
      wandGroup.visible = false;
      const wandStick = new THREE.Mesh(wandStickGeo, wandStickMat);
      wandStick.position.y = 0.41;
      wandStick.renderOrder = 8;
      const wandTip = new THREE.Mesh(wandTipGeo, wandTipMat);
      wandTip.position.y = 0.92;
      wandTip.renderOrder = 9;
      wandGroup.add(wandStick, wandTip);
      root.add(wandGroup);

      // --- Poof bursts: magic smoke + sparkles + flash ring at the edge where
      // the companion rolls off or re-enters. A tiny pool keeps triggering flat.
      const makePuffGeo = (count: number) => {
        const pos = new Float32Array(count * 3);
        const seeds = new Float32Array(count);
        for (let i = 0; i < count; i++) {
          const angle = (i / count) * Math.PI * 2 + Math.sin(i * 7.3) * 0.45;
          const z = Math.cos(i * 4.7 + 1.2) * 0.7;
          const planar = Math.sqrt(Math.max(0.1, 1 - z * z * 0.35));
          pos[i * 3] = Math.cos(angle) * planar;
          pos[i * 3 + 1] = Math.sin(angle) * planar * 0.82 + 0.25;
          pos[i * 3 + 2] = z * 0.3;
          seeds[i] = fract(Math.sin(i * 12.9898 + 3.11) * 43758.5453);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
        geo.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
        return geo;
      };
      const smokeGeo = makePuffGeo(12);
      const sparkGeo = makePuffGeo(11);
      const poofRingGeo = new THREE.RingGeometry(0.55, 1, 32);
      geometries.push(smokeGeo, sparkGeo, poofRingGeo);

      const POOF_DURATION = 0.72;
      const poofBursts: Array<{
        group: ThreeTypes.Group;
        smokeMat: ThreeTypes.ShaderMaterial;
        sparkMat: ThreeTypes.ShaderMaterial;
        ring: ThreeTypes.Mesh;
        ringMat: ThreeTypes.MeshBasicMaterial;
        age: number;
        active: boolean;
      }> = [];
      for (let i = 0; i < 4; i++) {
        const group = new THREE.Group();
        group.visible = false;
        scene.add(group);
        const smokeMat = new THREE.ShaderMaterial({
          uniforms: {
            uProgress: { value: 0 },
            uPointSize: { value: 18 },
            uSpread: { value: 44 },
            uColor: { value: currentAccent.clone() },
            uOpacity: { value: 0.9 },
          },
          vertexShader: PUFF_VERTEX,
          fragmentShader: PUFF_FRAGMENT,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        });
        const sparkMat = new THREE.ShaderMaterial({
          uniforms: {
            uProgress: { value: 0 },
            uPointSize: { value: 11 },
            uSpread: { value: 58 },
            uColor: { value: currentAccent.clone() },
            uOpacity: { value: 1 },
          },
          vertexShader: PUFF_VERTEX,
          fragmentShader: PUFF_FRAGMENT,
          transparent: true,
          depthTest: false,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const ringMat = new THREE.MeshBasicMaterial({
          color: currentAccent.clone(),
          transparent: true,
          opacity: 0,
          depthTest: false,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
        });
        materials.push(smokeMat, sparkMat, ringMat);
        const smoke = new THREE.Points(smokeGeo, smokeMat);
        smoke.frustumCulled = false;
        smoke.renderOrder = 6;
        const sparks = new THREE.Points(sparkGeo, sparkMat);
        sparks.frustumCulled = false;
        sparks.renderOrder = 7;
        const ring = new THREE.Mesh(poofRingGeo, ringMat);
        ring.renderOrder = 5;
        group.add(ring, smoke, sparks);
        poofBursts.push({ group, smokeMat, sparkMat, ring, ringMat, age: 0, active: false });
      }

      const spawnPoof = (side: -1 | 1, yScreen: number, width: number, height: number) => {
        const burst =
          poofBursts.find((candidate) => !candidate.active) ??
          poofBursts.reduce((oldest, candidate) =>
            candidate.age > oldest.age ? candidate : oldest
          );
        const edgeScreenX = side < 0 ? 14 : width - 14;
        burst.group.position.set(edgeScreenX - width / 2, height / 2 - yScreen, 0);
        burst.group.visible = true;
        burst.active = true;
        burst.age = 0;
        const white = new THREE.Color(0xffffff);
        (burst.smokeMat.uniforms.uColor.value as ThreeTypes.Color)
          .copy(currentAccent)
          .lerp(white, 0.55);
        (burst.sparkMat.uniforms.uColor.value as ThreeTypes.Color)
          .copy(currentAccent)
          .lerp(white, 0.25);
        (burst.ringMat.color as ThreeTypes.Color).copy(currentAccent).lerp(white, 0.2);
      };

      // --- Viewport / size
      let vw = 1;
      let vh = 1;
      let basePx = 52;
      let pixelRatio = 1;
      const resize = () => {
        vw = Math.max(1, window.innerWidth);
        vh = Math.max(1, window.innerHeight);
        pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
        renderer.setPixelRatio(pixelRatio);
        renderer.setSize(vw, vh, false);
        camera.left = -vw / 2;
        camera.right = vw / 2;
        camera.top = vh / 2;
        camera.bottom = -vh / 2;
        camera.updateProjectionMatrix();
        basePx = clamp(vw * 0.042, 40, 60);
      };
      resize();
      const onResize = () => resize();

      // --- Pointer (subtle tilt/parallax; passive, desktop fine pointer only)
      let pointerX = 0;
      let pointerY = 0;
      let pointerTargetX = 0;
      let pointerTargetY = 0;
      const onPointerMove = (event: PointerEvent) => {
        pointerTargetX = (event.clientX / Math.max(1, vw)) * 2 - 1;
        pointerTargetY = -((event.clientY / Math.max(1, vh)) * 2 - 1);
      };
      window.addEventListener("pointermove", onPointerMove, { passive: true });

      // --- Animation state
      let lastPhase: FlightPhase | null = null;
      let lastTime = performance.now();
      let elapsed = 0;
      let appear = 0;
      let currentPose = 0;
      let roamPresence = 0;
      let wasVisible = false;
      let raf = 0;
      let blinkCountdown = 2.2;
      let blinkPhase = 0;
      let isBlinking = false;
      let eyeLookX = 0;
      let eyeLookY = 0;
      let lastCrossLeg = -1;
      let lastCrossU = 0;

      const applyPalette = (next: ScenePalette) => {
        palette = next;
        (coreMat.uniforms.uBase.value as ThreeTypes.Color).set(next.objectBase);
        (coreMat.uniforms.uHighlight.value as ThreeTypes.Color).set(next.objectHighlight);
        (coreMat.uniforms.uRim.value as ThreeTypes.Color).set(next.objectRim);
        (edgeMat.uniforms.uColor.value as ThreeTypes.Color).set(next.objectArc);
        (arcMat.uniforms.uColor.value as ThreeTypes.Color).set(next.objectArc);
        (nodeMat.uniforms.uGlow.value as ThreeTypes.Color).set(next.objectHighlight);
        (haloMat.uniforms.uOpacity.value as number) = next.objectHaloStrength;
        wandStickMat.color.set(next.objectArc);
      };

      const tick = (now: number) => {
        raf = requestAnimationFrame(tick);
        if (disposed) return;

        const dt = clamp((now - lastTime) / 1000, 0, 0.05);
        lastTime = now;

        // Continuous animation loop while the layer is mounted (desktop
        // fine-pointer/no-reduced-motion only). Browsers pause RAF in hidden
        // tabs, and dt is clamped so returning never jumps.
        elapsed += dt;

        const isDark = document.documentElement.classList.contains("dark");
        const nextPalette = paletteFor(isDark);
        if (nextPalette !== palette) applyPalette(nextPalette);

        const activeIndex = getActiveProjectIndex();
        const scrollY = window.scrollY;
        const heroRect = heroAnchor.getBoundingClientRect();
        const dockRect = stageDock.getBoundingClientRect();
        const projectsRect = projectsSection.getBoundingClientRect();
        const stageLeft = stageElement?.getBoundingClientRect().left ?? 0;

        // Park just inside the top-left corner so the core sits in the upper
        // reading half while the project rows scroll. On narrower desktops
        // the stage starts close to the viewport edge, so shrink the core
        // only as much as needed for its halo/arcs + margins to sit left of it.
        const baseRadius = 1.86 * basePx;
        const projectScale = stageElement
          ? clamp((stageLeft - OBJECT_EDGE_MARGIN * 2) / (2 * baseRadius), 0.55, 1)
          : 1;
        const parkedRadius = baseRadius * projectScale;

        const flight = computeFlight({
          scrollY,
          viewportW: vw,
          viewportH: vh,
          heroAnchorDoc: {
            x: heroRect.left + heroRect.width / 2,
            y: heroRect.top + scrollY + heroRect.height / 2,
          },
          stageDock: {
            x: dockRect.left + parkedRadius + OBJECT_EDGE_MARGIN,
            y: dockRect.top + parkedRadius + OBJECT_EDGE_MARGIN,
          },
          projectScale,
          projectsTopDoc: projectsRect.top + scrollY,
          projectsBottomDoc: projectsRect.bottom + scrollY,
        });

        if (flight.phase !== lastPhase) {
          lastPhase = flight.phase;
          layer.dataset.phase = flight.phase;
        }

        // After Projects the core becomes a roaming companion: it hops from
        // gutter perch to gutter perch (alternating sides) with jumps and
        // full backflips, staying visible for the rest of the home page.
        const windows = getFlightWindows({
          viewportH: vh,
          projectsTopDoc: projectsRect.top + scrollY,
          projectsBottomDoc: projectsRect.bottom + scrollY,
        });
        const roam =
          flight.phase === "roam"
            ? computeRoamPose({
                scrollY,
                roamStart: windows.roamStart,
                viewportW: vw,
                viewportH: vh,
                dock: { x: flight.x, y: flight.y },
                radius: 1.86 * basePx * flight.scale,
                margin: OBJECT_EDGE_MARGIN,
              })
            : null;

        // Project accents/poses apply while docked; hero/travel use accent 0;
        // roaming cycles the shared 12-slot wheel per leap so each perch has
        // its own colour personality. Index maps through accentHex(), matching
        // the DOM accents on project rows/stage and other sections.
        const accentIndex =
          flight.phase === "hero" || flight.phase === "travel"
            ? 0
            : flight.phase === "project"
              ? activeIndex
              : roam
                ? roam.leg
                : 0;
        const accentHexValue = accentHex(isDark ? "dark" : "light", accentIndex);
        targetAccent.set(accentHexValue);
        const targetRgb = hexToRgb(accentHexValue);

        // Smoothing: appear fade, pointer parallax, accent + per-project pose.
        const smooth = 1 - Math.exp(-dt * 3.5);
        const colorSmooth = 1 - Math.exp(-dt * 5);
        appear += (1 - appear) * smooth;
        if (appear > 0.995) appear = 1;
        pointerX += (pointerTargetX - pointerX) * (1 - Math.exp(-dt * 4));
        pointerY += (pointerTargetY - pointerY) * (1 - Math.exp(-dt * 4));
        currentAccent.lerp(targetAccent, colorSmooth);
        for (let c = 0; c < 3; c++) {
          accentRgb[c] += (targetRgb[c] - accentRgb[c]) * colorSmooth;
        }
        const poseTarget = (accentIndex % 3) - 1;
        currentPose += (poseTarget - currentPose) * (1 - Math.exp(-dt * 4));
        roamPresence += ((roam ? 1 : 0) - roamPresence) * (1 - Math.exp(-dt * 5));

        // Trigger a magic poof each time the companion crosses an edge during
        // a wrap leg (left exit / right entry, and vice versa). Poofs are
        // time-animated after trigger so they play out smoothly even if the
        // reader stops scrolling mid-burst.
        if (roam && roam.crossing) {
          if (lastCrossLeg !== roam.leg) {
            lastCrossLeg = roam.leg;
            lastCrossU = roam.u;
          } else {
            const u = roam.u;
            const crossed = (threshold: number) =>
              (lastCrossU < threshold && u >= threshold) ||
              (lastCrossU > threshold && u <= threshold);
            if (crossed(0.42)) {
              spawnPoof(roam.side === 1 ? -1 : 1, roam.y, vw, vh);
            }
            if (crossed(0.58)) {
              spawnPoof(roam.side, roam.y, vw, vh);
            }
            lastCrossU = u;
          }
        } else {
          lastCrossLeg = -1;
          lastCrossU = 0;
        }

        const strength = flight.strength * appear;

        const objectRadius = 1.86 * basePx * flight.scale;
        // A little perched breathing/sway while roaming; during leaps the
        // hop already supplies the motion. Amplitude eases in/out with
        // roamPresence so phase changes never snap.
        const roamRest = roam ? 1 - roam.jump : 0;
        const roamIdle = roamRest * roamPresence;
        const bob = Math.sin(elapsed * 2.1) * Math.min(3.2, basePx * 0.055) * roamIdle;
        const sway = Math.sin(elapsed * 1.25) * Math.min(2.4, basePx * 0.04) * roamIdle;
        const targetX = (roam ? roam.x : flight.x) + sway;
        const targetY = (roam ? roam.y : flight.y) + bob;
        // Roam poses already know their safe perches and intentionally leave
        // the viewport during edge wraps; clamping them would pin the core to
        // the gutter instead of letting it roll off screen.
        const cx = roam
          ? targetX
          : clamp(
              targetX,
              objectRadius + OBJECT_EDGE_MARGIN,
              Math.max(objectRadius + OBJECT_EDGE_MARGIN, vw - objectRadius - OBJECT_EDGE_MARGIN)
            );
        const cy = roam
          ? targetY
          : clamp(
              targetY,
              objectRadius + OBJECT_EDGE_MARGIN,
              Math.max(objectRadius + OBJECT_EDGE_MARGIN, vh - objectRadius - OBJECT_EDGE_MARGIN)
            );

        // Feed the shared bridge + write our own canvas opacity.
        sceneVisual.x = cx / vw;
        sceneVisual.y = 1 - cy / vh;
        sceneVisual.strength = strength;
        sceneVisual.accent[0] = accentRgb[0];
        sceneVisual.accent[1] = accentRgb[1];
        sceneVisual.accent[2] = accentRgb[2];
        const canvasOpacity = Math.round(strength * 1000) / 1000;
        if (canvas.style.opacity !== String(canvasOpacity)) {
          canvas.style.opacity = String(canvasOpacity);
        }

        if (strength <= 0.002) {
          if (wasVisible) {
            renderer.clear();
            wasVisible = false;
          }
          return;
        }
        wasVisible = true;

        // --- Object pose
        const extraFlip = roam ? roam.flip : 0;
        const jumpAmount = roam ? roam.jump : 0;
        const faceTilt = 1 - 0.32 * roamPresence;
        core.rotation.y += dt * 0.12;
        core.rotation.x = Math.sin(elapsed * 0.25) * 0.12 + currentPose * 0.08;
        cageGroup.rotation.set(
          Math.sin(elapsed * 0.3) * 0.09 + currentPose * 0.05 + extraFlip * 0.16,
          -elapsed * 0.14 + currentPose * 0.12 + extraFlip * 0.32,
          elapsed * 0.06 + extraFlip * 0.24
        );
        arcs.forEach((arc, i) => {
          arc.group.rotation.set(
            arc.baseRx + currentPose * (i === 0 ? 0.08 : -0.06) + pointerY * 0.06,
            arc.baseRy + pointerX * 0.07 + extraFlip * 0.18,
            arc.baseRz +
              elapsed * arc.speed +
              currentPose * arc.poseTilt +
              extraFlip * (i === 0 ? 0.55 : -0.72)
          );
        });
        root.rotation.set(
          (pointerY * 0.14 + Math.sin(elapsed * 0.33) * 0.04) * faceTilt,
          (pointerX * 0.2 + Math.sin(elapsed * 0.27) * 0.05) * faceTilt,
          Math.sin(elapsed * 0.22) * 0.035 + currentPose * 0.06 + extraFlip
        );

        // --- Wand: handed over shortly before a wrap, held through the exit /
        // re-entry poofs, then lowered after landing.
        const wandAmount =
          roam && roam.crossing
            ? Math.min(smoothstep(0.02, 0.14, roam.u), 1 - smoothstep(0.86, 0.98, roam.u))
            : 0;
        const wandVisible = wandAmount > 0.015;
        wandGroup.visible = wandVisible;
        if (wandVisible) {
          wandGroup.scale.setScalar(0.55 + 0.45 * wandAmount);
          wandGroup.rotation.set(
            -0.1 + Math.sin(elapsed * 5.6) * 0.16 * wandAmount,
            0.15 * wandAmount,
            -0.55 + Math.sin(elapsed * 8.2) * 0.24 * wandAmount
          );
          wandStickMat.opacity = wandAmount;
          wandTipMat.opacity = wandAmount;
          wandTipMat.color.copy(currentAccent);
        }

        // --- Eyes: look toward the cursor (or the wand), blink regularly,
        // widen mid-leap.
        const objNdcX = (cx / vw) * 2 - 1;
        const objNdcY = 1 - (cy / vh) * 2;
        const relX = clamp(pointerTargetX - objNdcX, -1.5, 1.5);
        const relY = clamp(pointerTargetY - objNdcY, -1.5, 1.5);
        const lookTargetX =
          clamp(relX * 0.95 + Math.sin(elapsed * 0.55) * 0.16, -1, 1) * 0.06 +
          (roam ? roam.side * roam.jump * 0.018 : 0) +
          wandAmount * 0.032;
        const lookTargetY =
          clamp(relY * 0.8 + Math.sin(elapsed * 0.43) * 0.12, -1, 1) * 0.05 + wandAmount * 0.01;
        const lookEase = 1 - Math.exp(-dt * 10);
        eyeLookX += (lookTargetX - eyeLookX) * lookEase;
        eyeLookY += (lookTargetY - eyeLookY) * lookEase;

        let blinkAmount = 0;
        if (!isBlinking) {
          blinkCountdown -= dt;
          if (blinkCountdown <= 0) {
            isBlinking = true;
            blinkPhase = 0;
          }
        }
        if (isBlinking) {
          blinkPhase += dt / 0.16;
          if (blinkPhase >= 1) {
            isBlinking = false;
            blinkPhase = 0;
            blinkCountdown = 2.4 + Math.random() * 3.2;
          } else {
            blinkAmount = Math.sin(Math.PI * blinkPhase);
          }
        }

        const eyeWide = 1 + jumpAmount * 0.14;
        const eyeSquashY = eyeWide * (1 - 0.88 * blinkAmount);
        const browLift = jumpAmount * 0.075 + (roam ? Math.sin(elapsed * 2.1) * 0.01 : 0);
        const browTilt = jumpAmount * -0.1;
        for (const eye of eyes) {
          eye.pupil.position.x = eyeLookX;
          eye.pupil.position.y = eyeLookY;
          eye.eye.scale.set(eyeWide, eyeSquashY, 1);
          eye.brow.position.y = eye.browBaseY + browLift - blinkAmount * 0.035;
          eye.brow.rotation.z = eye.browBaseRot + browTilt * eye.side;
        }

        const stretch = jumpAmount * 0.07;
        const scale = basePx * flight.scale * (0.96 + 0.04 * appear);
        const worldX = cx - vw / 2;
        const worldY = vh / 2 - cy;
        root.position.set(worldX, worldY, 0);
        root.scale.set(scale * (1 + stretch), scale * (1 - stretch * 0.55), scale);
        halo.position.set(worldX, worldY, -40);
        halo.scale.setScalar(
          basePx * flight.scale * 3.0 * (0.85 + 0.15 * appear) * (1 + jumpAmount * 0.12)
        );

        // --- Poof burst playback
        const poofBase = basePx * flight.scale;
        for (const burst of poofBursts) {
          if (!burst.active) continue;
          burst.age += dt;
          const progress = burst.age / POOF_DURATION;
          if (progress >= 1) {
            burst.active = false;
            burst.group.visible = false;
            continue;
          }
          const eased = 1 - Math.pow(1 - progress, 2);
          (burst.smokeMat.uniforms.uProgress.value as number) = progress;
          (burst.smokeMat.uniforms.uPointSize.value as number) = poofBase * 0.26 * pixelRatio;
          (burst.smokeMat.uniforms.uSpread.value as number) = poofBase * 1.75;
          (burst.sparkMat.uniforms.uProgress.value as number) = Math.min(1, progress * 1.3);
          (burst.sparkMat.uniforms.uPointSize.value as number) = poofBase * 0.16 * pixelRatio;
          (burst.sparkMat.uniforms.uSpread.value as number) = poofBase * 2.1;
          burst.ring.scale.setScalar(poofBase * (0.3 + 0.9 * eased));
          burst.ringMat.opacity = Math.sin(Math.PI * Math.min(1, progress * 1.9)) * 0.5;
        }

        // --- Uniforms
        (coreMat.uniforms.uTime.value as number) = elapsed;
        (coreMat.uniforms.uAccent.value as ThreeTypes.Color).copy(currentAccent);
        (edgeMat.uniforms.uTime.value as number) = elapsed;
        (edgeMat.uniforms.uGlow.value as ThreeTypes.Color).copy(currentAccent);
        (nodeMat.uniforms.uTime.value as number) = elapsed;
        (nodeMat.uniforms.uCore.value as ThreeTypes.Color).copy(currentAccent);
        (nodeMat.uniforms.uPointSize.value as number) = basePx * pixelRatio * 0.46 * flight.scale;
        (arcMat.uniforms.uTime.value as number) = elapsed;
        (arcMat.uniforms.uGlow.value as ThreeTypes.Color).copy(currentAccent);
        tipMat.color.copy(currentAccent);
        (haloMat.uniforms.uGlow.value as ThreeTypes.Color).copy(currentAccent);
        (haloMat.uniforms.uOpacity.value as number) =
          palette.objectHaloStrength * Math.min(1, strength * 1.4);

        renderer.clear();
        renderer.render(haloScene, camera);
        renderer.render(scene, camera);
      };

      // --- Cleanup
      const dispose = () => {
        cancelAnimationFrame(raf);
        window.removeEventListener("resize", onResize);
        window.removeEventListener("pointermove", onPointerMove);
        for (const geo of geometries) geo.dispose();
        for (const mat of materials) mat.dispose();
        renderer.dispose();
        // Release the WebGL context promptly (important for Strict Mode double
        // mount and for leaving no stale context behind on unmount).
        try {
          renderer.forceContextLoss();
        } catch {
          // Older/atypical implementations may not support forceContextLoss.
        }
      };
      cleanup = dispose;

      window.addEventListener("resize", onResize, { passive: true });
      if (disposed) {
        dispose();
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    const cancelIdle = scheduleIdle(() => {
      boot().catch(() => {
        // The scene is decorative: any load/WebGL failure simply leaves the
        // page without it. Never surface an error to the console.
      });
    });

    return () => {
      disposed = true;
      cancelIdle();
      cleanup?.();
      resetSceneVisual();
    };
  }, [enabled]);

  if (!enabled) return null;

  return (
    <div ref={layerRef} className="fly-object-layer" aria-hidden="true">
      <canvas ref={canvasRef} className="fly-object-layer__canvas" />
      <span
        className="fly-object-layer__projects-dock"
        data-fly-anchor="projects"
        aria-hidden="true"
      />
    </div>
  );
}

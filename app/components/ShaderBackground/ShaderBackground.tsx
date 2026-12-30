"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { SCENE_PALETTE, accentHex, hexToRgb, type Rgb } from "../scene/scenePalette";
import { getAmbientAccentSlot, sceneVisual, subscribeAmbientAccent } from "../scene/sceneState";
import "./ShaderBackground.scss";

/**
 * Full-viewport WebGL2 neural-nebula background.
 *
 * One fragment shader paints an animated volumetric nebula, twinkling star
 * field and a sparse "neural constellation" (glowing synapses + links with
 * travelling pulses). The flying Three.js neural core feeds its screen
 * position and active-project accent into `sceneVisual`; this shader picks
 * those up so the constellation shifts toward the active accent and lights up
 * near the core.
 *
 * Until the first frame draws, a static CSS gradient (approximating the
 * shader palette) shows instead — see ShaderBackground.scss.
 *
 * The committed `bg01.webp` fallback layer is mounted (and its image fetched)
 * ONLY when WebGL initialization fails or the context is lost — on the normal
 * path the opaque canvas covers the background, so eagerly loading the image
 * wasted ~155 KiB on every page view (#86: it sat in the LCP window).
 *
 * Capability-gated rather than screen-width-gated: reduced motion, software
 * WebGL (SwiftShader/llvmpipe — including PageSpeed Insights headless runs),
 * low-memory/low-core devices get the static fallback image. Desktop GPUs run
 * the full 2× / 60fps shader; capable phones/tablets run a lite tier (1× DPR,
 * ~30fps) that steps down to the static fallback if frames stay slow.
 */

type Uniforms = {
  uTime: WebGLUniformLocation | null;
  uMouse: WebGLUniformLocation | null;
  uScroll: WebGLUniformLocation | null;
  uResolution: WebGLUniformLocation | null;
  uColorA: WebGLUniformLocation | null;
  uColorB: WebGLUniformLocation | null;
  uColorC: WebGLUniformLocation | null;
  uColorD: WebGLUniformLocation | null;
  uStarColor: WebGLUniformLocation | null;
  uStarIntensity: WebGLUniformLocation | null;
  uNetworkTint: WebGLUniformLocation | null;
  uObject: WebGLUniformLocation | null;
  uObjectStrength: WebGLUniformLocation | null;
  uObjectAccent: WebGLUniformLocation | null;
  uAmbient: WebGLUniformLocation | null;
};

const FRAGMENT_SHADER = `
precision highp float;

uniform vec2 uResolution;
uniform vec2 uMouse;
uniform float uTime;
uniform float uScroll;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uColorC;
uniform vec3 uColorD;
uniform vec3 uStarColor;
uniform float uStarIntensity;
uniform vec3 uNetworkTint;
uniform vec2 uObject;
uniform float uObjectStrength;
uniform vec3 uObjectAccent;
uniform float uAmbient;

// 2D simplex noise — Ashima/Stefan Gustavson.
vec3 permute(vec3 x){ return mod(((x*34.0)+1.0)*x, 289.0); }
float snoise(vec2 v){
  const vec4 C = vec4(0.211324865405187, 0.366025403784439,
                     -0.577350269189626, 0.024390243902439);
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1  = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod(i, 289.0);
  vec3 p = permute( permute( i.y + vec3(0.0, i1.y, 1.0 ))
                  + i.x + vec3(0.0, i1.x, 1.0 ));
  vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
  m = m*m; m = m*m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * ( a0*a0 + h*h );
  vec3 g;
  g.x  = a0.x  * x0.x  + h.x  * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

// FBM layered noise for softer fields.
float fbm(vec2 p){
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    v += a * snoise(p);
    p *= 2.02;
    a *= 0.5;
  }
  return v;
}

float hash21(vec2 p){
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p){
  return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453);
}

float segmentDist(vec2 p, vec2 a, vec2 b){
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
  return length(pa - ba * h);
}

// Sparse knowledge-graph constellation on a jittered grid: concept hubs
// (ringed nodes with label skeletons) linked to instance nodes by solid,
// pulsed relations, and to neighbouring hubs by dashed associative links.
// Drawn in the background over the nebula — the Three.js neural core is the
// crisp foreground counterpart of this field.
float neuralField(vec2 uv, float aspect, float time, float scroll){
  vec2 q = vec2(uv.x * aspect, uv.y);
  q += vec2(sin(time * 0.045) * 0.05, -scroll * 0.22);
  float scale = 5.0;
  vec2 g = q * scale;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float acc = 0.0;

  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 o = vec2(float(i), float(j));
      vec2 c = id + o;

      // Leave some cells empty so clusters and relations read as a graph
      // rather than a uniform lattice.
      float present = step(0.12, hash21(c + 2.3));
      if (present > 0.5) {
        // Roughly two-fifths of nodes are concept hubs; the rest are instances.
        float isHub = step(0.58, hash21(c + 5.7));
        vec2 rnd = hash22(c + 3.7);
        // Hubs sit compactly near cell centres; instances roam wider.
        vec2 local = mix(
          0.17 + 0.66 * rnd,
          0.5 + 0.34 * (rnd - 0.5),
          isHub
        );
        vec2 a = o + local;
        float phase = hash21(c + 17.3);
        float d = length(f - a);
        float twinkle = 0.58 + 0.42 * sin(time * 0.85 + phase * 6.28318);

        // Node core + soft glow (hubs are larger).
        acc += smoothstep(mix(0.08, 0.13, isHub), 0.0, d) * (0.55 + 0.45 * twinkle);
        acc += pow(smoothstep(mix(0.27, 0.4, isHub), 0.0, d), 2.4) * 0.26 * twinkle;

        if (isHub > 0.5) {
          vec2 rel = f - a;

          // Concept ring: thin segmented orbit around a hub.
          float ang = atan(rel.y, rel.x);
          float ring = smoothstep(0.022, 0.0, abs(length(rel) - 0.185));
          float segments = step(
            0.26,
            fract((ang / 6.28318) * 10.0 + phase * 2.0 + time * 0.025)
          );
          acc += ring * segments * 0.62;

          // Label skeleton under hubs: a primary pill + an optional short tag.
          vec2 lp = rel - vec2(0.0, -0.275);
          float len = 0.17 + 0.11 * hash21(c + 9.2);
          float label = smoothstep(0.022, 0.0, abs(lp.y)) *
            smoothstep(len, len - 0.035, abs(lp.x));
          float tag = smoothstep(0.018, 0.0, abs(lp.y - 0.065)) *
            smoothstep(len * 0.55, len * 0.55 - 0.025, abs(lp.x)) *
            step(0.42, hash21(c + 41.0));
          acc += (label + tag * 0.62) * 0.36;
        }

        // Relation to the right neighbour: solid + pulsed for instance links,
        // dashed when both ends are hubs (associative "related-to" edge).
        if (i < 1) {
          vec2 cr = c + vec2(1.0, 0.0);
          float pr = step(0.12, hash21(cr + 2.3));
          float hr = step(0.58, hash21(cr + 5.7));
          float hubPair = isHub * hr;
          float er = hash21(c + vec2(7.1, 3.7));
          if (pr > 0.5 && er > mix(0.42, 0.16, hubPair)) {
            vec2 rndR = hash22(cr + 3.7);
            vec2 aR = o + vec2(1.0, 0.0) + mix(
              0.17 + 0.66 * rndR,
              0.5 + 0.34 * (rndR - 0.5),
              hr
            );
            vec2 ba = aR - a;
            float h = clamp(dot(f - a, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
            float sd = length((f - a) - ba * h);
            if (hubPair > 0.5) {
              float dash = fract(h * 6.5 - time * 0.1 + phase * 3.0);
              float dots = smoothstep(0.35, 0.42, dash) *
                (1.0 - smoothstep(0.82, 0.9, dash));
              acc += smoothstep(0.028, 0.0, sd) * (0.16 + 0.5 * dots);
            } else {
              float pulse = pow(
                0.5 + 0.5 * sin(6.28318 * (h - time * 0.16 + er * 3.1)),
                9.0
              );
              acc += smoothstep(0.032, 0.0, sd) * (0.22 + 0.9 * pulse);
            }
          }
        }

        // Relation to the upper neighbour, same grammar.
        if (j < 1) {
          vec2 cu = c + vec2(0.0, 1.0);
          float pu = step(0.12, hash21(cu + 2.3));
          float hu = step(0.58, hash21(cu + 5.7));
          float hubPair = isHub * hu;
          float eu = hash21(c + vec2(19.3, 5.9));
          if (pu > 0.5 && eu > mix(0.46, 0.2, hubPair)) {
            vec2 rndU = hash22(cu + 3.7);
            vec2 aU = o + vec2(0.0, 1.0) + mix(
              0.17 + 0.66 * rndU,
              0.5 + 0.34 * (rndU - 0.5),
              hu
            );
            vec2 ba = aU - a;
            float h = clamp(dot(f - a, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
            float sd = length((f - a) - ba * h);
            if (hubPair > 0.5) {
              float dash = fract(h * 6.5 - time * 0.09 + phase * 5.0);
              float dots = smoothstep(0.35, 0.42, dash) *
                (1.0 - smoothstep(0.82, 0.9, dash));
              acc += smoothstep(0.028, 0.0, sd) * (0.16 + 0.5 * dots);
            } else {
              float pulse = pow(
                0.5 + 0.5 * sin(6.28318 * (h - time * 0.14 + eu * 9.7)),
                9.0
              );
              acc += smoothstep(0.032, 0.0, sd) * (0.22 + 0.9 * pulse);
            }
          }
        }
      }
    }
  }
  return acc;
}

// Sparse twinkling star field on a jittered grid. "size" is the star radius
// as a fraction of a cell; "density" is the fraction of cells holding a star.
float starLayer(vec2 p, float scale, float density, float size, float t){
  vec2 g = p * scale;
  vec2 id = floor(g);
  vec2 f = fract(g);
  float h = hash21(id);
  float on = step(h, density);
  vec2 spos = vec2(hash21(id + 13.7), hash21(id + 91.3)) * 0.84 + 0.08;
  float d = length(f - spos);
  float core = (1.0 - smoothstep(0.0, size, d)) * on * (0.4 + 0.6 * hash21(id + 5.0));
  float tw = 0.7 + 0.3 * sin(t * (0.4 + h * 1.1) + h * 40.0);
  return core * tw;
}

void main(){
  vec2 uv = gl_FragCoord.xy / uResolution.xy;
  vec2 p = uv;
  // Correct aspect so noise fields don't stretch.
  float aspect = uResolution.x / uResolution.y;
  p.x *= aspect;

  float t = uTime * 0.05;
  // Mouse parallax — small shift toward cursor.
  vec2 m = (uMouse - 0.5) * 0.6;
  p += m * 0.15;

  // Scroll nudges the nebula vertically.
  p.y += uScroll * 0.4;

  float n1 = fbm(p * 1.2 + vec2(t, -t * 0.7));
  float n2 = fbm(p * 1.8 - vec2(t * 0.6, t * 0.9) + n1 * 0.6);

  float mask1 = smoothstep(-0.2, 0.6, n1);
  float mask2 = smoothstep(0.0, 0.8, n2);
  float mask3 = smoothstep(0.2, 0.5, (n1 + n2) * 0.5);

  vec3 col = mix(uColorA, uColorB, mask1);
  col = mix(col, uColorC, mask2 * 0.85);
  col = mix(col, uColorD, mask3 * 0.4);

  // Non-home routes (blog list + posts): low-amplitude ambient accent wash
  // across the nebula itself. No second orb is drawn; uAmbient is 0 on home
  // routes (where the flying core's bloom takes over) and for reduced-motion
  // visitors on non-blog routes. Light mode uses a lower strength in JS so
  // the paper backdrop stays readable; dark mode can carry more hue.
  col = mix(col, uObjectAccent, mask2 * uAmbient);
  col = mix(col, uObjectAccent, mask3 * uAmbient * 0.55);
  col += uObjectAccent * mask2 * uAmbient * 0.12;

  // Flying neural core: soft accent bloom through the nebula while it is on
  // screen. Kept low-amplitude so text contrast never depends on it.
  vec2 objDelta = (uv - uObject) * vec2(aspect, 1.0);
  float objGlow = exp(-dot(objDelta, objDelta) * 11.0) * uObjectStrength;
  col = mix(col, uObjectAccent, objGlow * 0.12);
  col += uObjectAccent * objGlow * 0.045;

  // --- Starfield: two parallax depth layers, slow twinkle. ---
  vec2 sp = uv * vec2(aspect, 1.0) + m * 0.04 + vec2(0.0, -uScroll * 0.06);
  float stars = starLayer(sp, 22.0, 0.14, 0.10, uTime) * 0.9
              + starLayer(sp * 1.6 + 17.3, 34.0, 0.11, 0.06, uTime * 1.3) * 0.55;
  col += uStarColor * stars * uStarIntensity;

  // --- Neural constellation field. Picks up the active-project accent and
  // brightens near the flying core. ---
  float net = neuralField(uv, aspect, uTime, uScroll);
  float nearCore = exp(-dot(objDelta, objDelta) * 2.6) * uObjectStrength;
  vec3 netColor = mix(
    uNetworkTint,
    uObjectAccent,
    clamp(0.34 + 0.42 * uObjectStrength + 0.24 * nearCore + 0.6 * uAmbient, 0.0, 0.9)
  );
  col = mix(col, netColor, clamp(net * (0.28 + 0.15 * nearCore + 0.12 * uAmbient), 0.0, 0.65));
  col += uObjectAccent * net * nearCore * 0.1;

  // Subtle vignette to keep content readable.
  float d = distance(uv, vec2(0.5));
  col *= smoothstep(1.05, 0.2, d);

  gl_FragColor = vec4(col, 1.0);
}
`;

const VERTEX_SHADER = `
attribute vec2 aPosition;
void main(){
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    console.warn("ShaderBackground shader compile failed:", gl.getShaderInfoLog(shader));
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

type ShaderTier = "off" | "lite" | "full";

// Capability detection instead of a screen-width gate: modern phones with a
// real GPU + enough cores get a reduced-cost shader ("lite"), while software
// renderers (SwiftShader/llvmpipe — including PageSpeed Insights' headless
// Chrome) and low-memory devices get the static image fallback.
let cachedShaderTier: ShaderTier | null = null;

function detectShaderTier(): ShaderTier {
  if (typeof window === "undefined") return "off";
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return "off";

  const nav = navigator as Navigator & {
    connection?: { saveData?: boolean };
    deviceMemory?: number;
  };
  if (nav.connection?.saveData) return "off";

  let probeGl: WebGL2RenderingContext | null = null;
  try {
    const probe = document.createElement("canvas");
    probeGl = probe.getContext("webgl2", {
      antialias: false,
      alpha: false,
      powerPreference: "default",
    });
    if (!probeGl) return "off";

    const debugInfo = probeGl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(
      (debugInfo && probeGl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) ||
        probeGl.getParameter(probeGl.RENDERER)
    ).toLowerCase();
    if (/swiftshader|llvmpipe|softpipe|software|swangle|basic render/.test(renderer)) {
      return "off";
    }
  } catch {
    return "off";
  } finally {
    probeGl?.getExtension("WEBGL_lose_context")?.loseContext();
  }

  const cores = navigator.hardwareConcurrency ?? 4;
  const memory = nav.deviceMemory;
  const finePointer = window.matchMedia("(pointer: fine)").matches;

  if (cores <= 2) return "off";
  if (memory !== undefined && memory <= 2) return "off";
  if (finePointer && cores >= 4) return "full";
  // Coarse-pointer phones/tablets: only run the reduced-cost tier on devices
  // with enough CPU/memory headroom.
  if (cores >= 6 && (memory === undefined || memory >= 4)) return "lite";
  return "off";
}

function getShaderTierSnapshot(): ShaderTier {
  cachedShaderTier ??= detectShaderTier();
  return cachedShaderTier;
}

function getShaderTierServerSnapshot(): ShaderTier {
  return "full";
}

function useMatchesMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => true
  );
}

export default function ShaderBackground() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tier = useSyncExternalStore(
    () => () => {},
    getShaderTierSnapshot,
    getShaderTierServerSnapshot
  );
  const motionAllowed = useMatchesMediaQuery("(prefers-reduced-motion: no-preference)");
  // Mounts (and fetches) the bg01.webp fallback whenever the shader can't or
  // shouldn't run: reduced motion, low-end/software WebGL, no WebGL2, or a
  // lost GL context.
  const [showFallback, setShowFallback] = useState(false);
  const shaderAllowed = motionAllowed && tier !== "off";
  const useFallback = !shaderAllowed || showFallback;

  useEffect(() => {
    if (!shaderAllowed || showFallback) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    // Canvas goes transparent if the GL context is lost at runtime — bring
    // the fallback image back when that happens.
    const onContextLost = () => setShowFallback(true);

    const prefersReducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      powerPreference: "high-performance",
    });
    if (!gl) {
      // WebGL2 unavailable — show the committed image fallback.
      setShowFallback(true);
      return;
    }

    // --- Program setup ---
    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    if (!vs || !fs) {
      setShowFallback(true);
      return;
    }

    const program = gl.createProgram();
    if (!program) {
      setShowFallback(true);
      return;
    }
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn("ShaderBackground program link failed:", gl.getProgramInfoLog(program));
      setShowFallback(true);
      return;
    }
    gl.useProgram(program);
    canvas.addEventListener("webglcontextlost", onContextLost);

    // Full-screen triangle — covers clip space without a quad.
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const aPosition = gl.getAttribLocation(program, "aPosition");
    gl.enableVertexAttribArray(aPosition);
    gl.vertexAttribPointer(aPosition, 2, gl.FLOAT, false, 0, 0);

    const uniforms: Uniforms = {
      uTime: gl.getUniformLocation(program, "uTime"),
      uMouse: gl.getUniformLocation(program, "uMouse"),
      uScroll: gl.getUniformLocation(program, "uScroll"),
      uResolution: gl.getUniformLocation(program, "uResolution"),
      uColorA: gl.getUniformLocation(program, "uColorA"),
      uColorB: gl.getUniformLocation(program, "uColorB"),
      uColorC: gl.getUniformLocation(program, "uColorC"),
      uColorD: gl.getUniformLocation(program, "uColorD"),
      uStarColor: gl.getUniformLocation(program, "uStarColor"),
      uStarIntensity: gl.getUniformLocation(program, "uStarIntensity"),
      uNetworkTint: gl.getUniformLocation(program, "uNetworkTint"),
      uObject: gl.getUniformLocation(program, "uObject"),
      uObjectStrength: gl.getUniformLocation(program, "uObjectStrength"),
      uObjectAccent: gl.getUniformLocation(program, "uObjectAccent"),
      uAmbient: gl.getUniformLocation(program, "uAmbient"),
    };

    // --- Theme detection ---
    const isDark = () => document.documentElement.classList.contains("dark");
    const getPalette = () => (isDark() ? SCENE_PALETTE.dark : SCENE_PALETTE.light);
    let darkTheme = isDark();
    let restAccent: Rgb = hexToRgb(accentHex(darkTheme ? "dark" : "light", 0));
    // Smoothed ambient accent for blog routes; eases toward the active wheel
    // slot without ever being used while the home page's object layer is on.
    const ambientCurrent: Rgb = [...restAccent];
    let ambientTarget: Rgb = [...restAccent];
    let lastFrameNow = performance.now();
    const applyPalette = () => {
      darkTheme = isDark();
      const p = getPalette();
      restAccent = hexToRgb(accentHex(darkTheme ? "dark" : "light", 0));
      gl.uniform3f(uniforms.uColorA, p.a[0], p.a[1], p.a[2]);
      gl.uniform3f(uniforms.uColorB, p.b[0], p.b[1], p.b[2]);
      gl.uniform3f(uniforms.uColorC, p.c[0], p.c[1], p.c[2]);
      gl.uniform3f(uniforms.uColorD, p.d[0], p.d[1], p.d[2]);
      gl.uniform3f(uniforms.uStarColor, p.starColor[0], p.starColor[1], p.starColor[2]);
      gl.uniform1f(uniforms.uStarIntensity, p.starIntensity);
      gl.uniform3f(uniforms.uNetworkTint, p.networkTint[0], p.networkTint[1], p.networkTint[2]);
    };
    applyPalette();

    const themeObserver = new MutationObserver(applyPalette);
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    // --- Pointer + scroll state ---
    const mouse = { x: 0.5, y: 0.5 };
    const targetMouse = { x: 0.5, y: 0.5 };
    let targetScroll = 0;
    let currentScroll = 0;

    const onPointerMove = (e: PointerEvent) => {
      targetMouse.x = e.clientX / window.innerWidth;
      targetMouse.y = 1 - e.clientY / window.innerHeight;
    };
    const onScroll = () => {
      const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      targetScroll = Math.min(1, Math.max(0, window.scrollY / max));
    };
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    // --- Resize ---
    // Lite tier: 1x pixel density (≈4× fewer fragment-shader pixels than DPR 2).
    let lite = tier === "lite";
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, lite ? 1 : 2);
      const w = Math.max(1, Math.floor(window.innerWidth * dpr));
      const h = Math.max(1, Math.floor(window.innerHeight * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        gl.viewport(0, 0, w, h);
        gl.uniform2f(uniforms.uResolution, w, h);
      }
    };
    resize();
    window.addEventListener("resize", resize);

    // --- Render loop ---
    let raf = 0;
    let lastDraw = 0;
    let frameCostAvg = 0;
    let sampleFrames = 0;
    const start = performance.now();
    const render = (now: number) => {
      // Lite tier caps the shader at ~30fps; the callback is cheap when skipped.
      if (lite && now - lastDraw < 1000 / 30) {
        if (!prefersReducedMotion) raf = requestAnimationFrame(render);
        return;
      }
      lastDraw = now;
      const drawStart = performance.now();

      // Ease mouse + scroll toward target for buttery follow.
      mouse.x += (targetMouse.x - mouse.x) * 0.06;
      mouse.y += (targetMouse.y - mouse.y) * 0.06;
      currentScroll += (targetScroll - currentScroll) * 0.08;

      const dt = Math.min(0.05, Math.max(0, (now - lastFrameNow) / 1000));
      lastFrameNow = now;
      const t = prefersReducedMotion ? 0 : (now - start) / 1000;
      gl.uniform1f(uniforms.uTime, t);
      gl.uniform2f(uniforms.uMouse, mouse.x, mouse.y);
      gl.uniform1f(uniforms.uScroll, currentScroll);
      // Read the object layer's live screen-space state. When no object layer
      // is mounted (reduced motion, touch, non-home routes) fall back to the
      // resting accent, or the blog route's ambient wheel accent.
      const hasObject = sceneVisual.strength > 0.001;
      const ambientSlot = getAmbientAccentSlot();
      const hasAmbient = !hasObject && ambientSlot !== null;
      const targetAccent = hasAmbient
        ? hexToRgb(accentHex(darkTheme ? "dark" : "light", ambientSlot))
        : restAccent;
      ambientTarget = targetAccent;
      const accentEase = prefersReducedMotion ? 1 : 1 - Math.exp(-dt * 2);
      for (let c = 0; c < 3; c++) {
        ambientCurrent[c] += (ambientTarget[c] - ambientCurrent[c]) * accentEase;
      }
      const accent = hasObject ? sceneVisual.accent : ambientCurrent;
      const ambientStrength = hasAmbient ? (darkTheme ? 0.24 : 0.11) : 0;
      gl.uniform2f(uniforms.uObject, sceneVisual.x, sceneVisual.y);
      gl.uniform1f(uniforms.uObjectStrength, hasObject ? sceneVisual.strength : 0);
      gl.uniform1f(uniforms.uAmbient, ambientStrength);
      gl.uniform3f(uniforms.uObjectAccent, accent[0], accent[1], accent[2]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      // Adaptive fallback: if frames stay slow, drop full → lite → static.
      frameCostAvg += (performance.now() - drawStart - frameCostAvg) * 0.1;
      sampleFrames++;
      if (sampleFrames >= 24) {
        if (frameCostAvg > 30) {
          if (!lite) {
            lite = true;
            resize();
          } else {
            setShowFallback(true);
            return;
          }
        }
        sampleFrames = 0;
        frameCostAvg = 0;
      }

      if (!prefersReducedMotion) {
        raf = requestAnimationFrame(render);
      }
    };
    raf = requestAnimationFrame(render);

    // Reduced-motion draws a single static frame, so repaint explicitly when
    // a blog route swaps its ambient accent.
    const unsubscribeAmbient = prefersReducedMotion
      ? subscribeAmbientAccent(() => render(performance.now()))
      : () => {};

    // --- Cleanup ---
    return () => {
      cancelAnimationFrame(raf);
      unsubscribeAmbient();
      canvas.removeEventListener("webglcontextlost", onContextLost);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", resize);
      themeObserver.disconnect();
      gl.deleteBuffer(buffer);
      gl.deleteProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [shaderAllowed, showFallback, tier]);

  return (
    <div className="shader-background" aria-hidden="true">
      <canvas ref={canvasRef} className="shader-background__canvas" />
      {useFallback && <div className="shader-background__fallback" />}
    </div>
  );
}

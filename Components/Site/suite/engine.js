import { smooth } from "../SmoothScroll";
import { COUNT, buildSeeds, buildShapes } from "./shapes";

/*
  The Suite — 6,000 particles, one for every test case Madhan automated at Rappit.

  A small raw-WebGL engine (one draw call of GL_POINTS, no libraries). Each particle has a "from" and a
  "to" position; the vertex shader blends them with a per-particle stagger, so one shape melts into the
  next. Colour is a test status — pending (blue-white), failing (coral) or passed (mint) — and a
  pass-wave sweeps through particle order. The pointer parts the field, a click sends a shockwave, the
  scroll makes it sway, and the intro blooms it out of a single point while the camera dollies in.

  Sections talk to it through the `suite` bridge below (the hero run, and anchor elements).
*/

export const suite = { engine: null, anchors: {} };

const FOV = (35 * Math.PI) / 180;
const CAM = 6;
const MORPH = 1.9; // seconds for a full shape-to-shape morph

// How the field looks while each section crosses the middle of the viewport.
// x / y: offset as a fraction of the visible half-width / half-height (or follow an anchor element).
// spin: [around X, around Y] rad/s — an axis that doesn't spin eases back to rest.
const DEFAULTS = { x: 0, y: 0, scale: 1, dim: 1, tilt: 0, spin: [0, 0], face: false, pass: 1, fail: 0, chaos: 0, anchor: false };
export const STATES = {
  top: { shape: "core", scale: 1.16, tilt: 0.3, spin: [0, 0.14], pass: "hero", fail: 0.3, anchor: true },
  about: { shape: "chaos", dim: 0.62, spin: [0, 0.03], pass: 0, fail: 1, chaos: 1 },
  experience: { shape: "helix", dim: 0.42, tilt: 0.16, spin: [0.3, 0] },
  frameworks: { shape: "lattice", x: 0.32, dim: 0.46, tilt: 0.5, spin: [0.05, 0.15] },
  capabilities: { shape: "lattice", x: -0.3, dim: 0.4, tilt: 0.5, spin: [0.05, 0.15] },
  work: { shape: "galaxy", dim: 0.36, tilt: 1.05, spin: [0, 0.07] },
  achievements: { shape: "galaxy", x: 0.2, y: 0.08, dim: 0.42, tilt: 1.12, spin: [0, 0.07] },
  recognition: { shape: "galaxy", x: -0.2, dim: 0.42, tilt: 1.0, spin: [0, 0.07] },
  contact: { shape: "check", x: 0.42, y: 0.16, scale: 0.72, dim: 0.95, face: true, pass: "draw", anchor: true },
};
// Portrait screens: centre things and keep them calmer behind the stacked text.
const PORTRAIT = {
  top: { scale: 1 },
  frameworks: { x: 0 },
  capabilities: { x: 0 },
  achievements: { x: 0 },
  recognition: { x: 0 },
  contact: { scale: 0.86, dim: 0.75 },
};

const VERT = `
attribute vec3 aFrom;
attribute vec3 aTo;
attribute vec4 aSeed;

uniform mat4 uProj;
uniform mat3 uRot;
uniform vec3 uOffset;
uniform float uCamZ;
uniform float uMix;
uniform float uBloom;
uniform float uScale;
uniform float uTime;
uniform float uChaos;
uniform vec2 uMouse;
uniform float uMouseK;
uniform vec4 uShock;
uniform float uVel;
uniform float uAspect;
uniform float uPx;
uniform float uSize;
uniform float uPass;
uniform float uFail;
uniform float uDim;
uniform float uFlash;

varying vec3 vColor;
varying float vAlpha;

void main() {
  // Morph: staggered per particle, with a little outward burst mid-flight.
  float m = clamp((uMix - aSeed.x * 0.45) / 0.55, 0.0, 1.0);
  m = m * m * (3.0 - 2.0 * m);
  vec3 p = mix(aFrom, aTo, m);
  p += normalize(p + vec3(0.0001)) * sin(m * 3.14159265) * (0.18 + aSeed.y * 0.35);

  // Idle drift — tiny, except in the "manual testing" cloud.
  float t = uTime;
  p += vec3(sin(t * 0.7 + aSeed.z * 31.0), cos(t * 0.6 + aSeed.x * 27.0), sin(t * 0.5 + aSeed.y * 19.0))
     * (0.006 + uChaos * 0.08);

  // Intro bloom: the whole suite bursts out of one point (staggered ease-out-back).
  float b = clamp((uBloom - aSeed.x * 0.35) / 0.65, 0.0, 1.0);
  // (GLSL pow() is undefined for negative bases, so powers of (b - 1) are written out.)
  float bm = b - 1.0;
  float bb = 1.0 + 2.70158 * bm * bm * bm + 1.70158 * bm * bm;
  p *= bb * uScale;

  p = uRot * p + uOffset;
  vec4 clip = uProj * vec4(p.x, p.y, p.z - uCamZ, 1.0);
  vec2 ndc = clip.xy / clip.w;

  // Pointer: the field parts around the cursor.
  vec2 d = ndc - uMouse;
  d.x *= uAspect;
  float dist = length(d);
  float push = (1.0 - smoothstep(0.0, 0.3, dist)) * uMouseK;
  vec2 dir = d / max(dist, 0.0001);
  ndc += vec2(dir.x / uAspect, dir.y) * push * 0.085;

  // Click: an expanding shockwave ring that shoves and lights particles.
  float age = uTime - uShock.z;
  vec2 s = ndc - uShock.xy;
  s.x *= uAspect;
  float sl = length(s);
  float band = (sl - age * 1.4) * 7.0;
  float ring = exp(-band * band) * exp(-age * 1.5) * uShock.w * step(0.0, age);
  vec2 sd = s / max(sl, 0.0001);
  ndc += vec2(sd.x / uAspect, sd.y) * ring * 0.055;

  // Scroll sway: nearer (bigger) particles lag a little more.
  ndc.y += uVel * (0.008 + aSeed.y * 0.03);

  gl_Position = vec4(ndc * clip.w, clip.z, clip.w);

  // Test status. Particles whose order is below the pass-wave have passed.
  float passed = smoothstep(aSeed.w - 0.004, aSeed.w + 0.004, uPass);
  float fw = (uPass - aSeed.w) * 60.0;
  float front = exp(-fw * fw) * step(0.002, uPass) * step(uPass, 0.998);
  vec3 passCol = mix(vec3(0.20, 0.80, 0.55), vec3(0.66, 0.98, 0.84), aSeed.z);
  passCol = mix(passCol, vec3(0.43, 0.76, 1.0), step(0.88, aSeed.z) * 0.85);
  float failing = step(1.0 - 0.2 * uFail, fract(aSeed.z * 7.31 + aSeed.x * 3.17));
  vec3 pendCol = mix(vec3(0.46, 0.56, 0.78), vec3(1.0, 0.38, 0.32), failing);
  vec3 col = mix(pendCol, passCol, passed);
  col += vec3(0.8, 1.0, 0.9) * (front * 1.3 + ring * 1.6);
  col *= 1.0 + uFlash * 0.9;
  vColor = col;

  float alive = smoothstep(0.0, 0.25, b);
  vAlpha = alive * (uDim * (0.55 + 0.65 * aSeed.y) * mix(0.75, 1.0, passed) + front * 0.7 + ring * 0.6);
  float size = uSize * (0.6 + aSeed.y * 1.1) * (1.0 + front * 1.2 + ring * 1.3 + uFlash * 0.25);
  gl_PointSize = max(1.0, size * uPx * (6.0 / clip.w));
}
`;

const FRAG = `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  if (d > 1.0) discard;
  float glow = pow(1.0 - d, 2.4);
  float core = 1.0 - smoothstep(0.0, 0.42, d);
  float a = (glow * 0.7 + core * 0.55) * vAlpha;
  gl_FragColor = vec4(vColor * a, a);
}
`;

const UNIFORMS = [
  "uProj", "uRot", "uOffset", "uCamZ", "uMix", "uBloom", "uScale", "uTime", "uChaos", "uMouse", "uMouseK",
  "uShock", "uVel", "uAspect", "uPx", "uSize", "uPass", "uFail", "uDim", "uFlash",
];

function compile(gl, type, src) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    if (process.env.NODE_ENV !== "production") console.warn("[Suite]", gl.getShaderInfoLog(sh));
    return null;
  }
  return sh;
}

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

// Column-major mat3 for Rx(a) · Ry(b) · Rx(c), written into `out` (no per-frame allocation).
function rotation(out, a, b, c) {
  const ca = Math.cos(a), sa = Math.sin(a);
  const cb = Math.cos(b), sb = Math.sin(b);
  const cc = Math.cos(c), sc = Math.sin(c);
  // Ry(b) · Rx(c), row-major
  const m = [cb, sb * sc, sb * cc, 0, cc, -sc, -sb, cb * sc, cb * cc];
  // Rx(a) · m
  const r = [
    m[0], m[1], m[2],
    ca * m[3] - sa * m[6], ca * m[4] - sa * m[7], ca * m[5] - sa * m[8],
    sa * m[3] + ca * m[6], sa * m[4] + ca * m[7], sa * m[5] + ca * m[8],
  ];
  out[0] = r[0];
  out[1] = r[3];
  out[2] = r[6];
  out[3] = r[1];
  out[4] = r[4];
  out[5] = r[7];
  out[6] = r[2];
  out[7] = r[5];
  out[8] = r[8];
  return out;
}

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const TAU = Math.PI * 2;
const nearestTurn = (a) => Math.round(a / TAU) * TAU;
const clock = () => performance.now() / 1000;

export function createSuite(canvas, { reduce = false } = {}) {
  const gl = canvas.getContext("webgl", {
    alpha: true,
    antialias: false,
    depth: false,
    premultipliedAlpha: true,
    powerPreference: "high-performance",
  });
  if (!gl) return null;
  const vs = compile(gl, gl.VERTEX_SHADER, VERT);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  gl.useProgram(prog);

  const U = Object.fromEntries(UNIFORMS.map((n) => [n, gl.getUniformLocation(prog, n)]));
  const seeds = buildSeeds();
  const from = new Float32Array(COUNT * 3);
  const to = new Float32Array(COUNT * 3);
  const tmp = new Float32Array(COUNT * 3);

  const attr = (name, size, data, usage) => {
    const buf = gl.createBuffer();
    const loc = gl.getAttribLocation(prog, name);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
    return buf;
  };
  const bufFrom = attr("aFrom", 3, from, gl.DYNAMIC_DRAW);
  const bufTo = attr("aTo", 3, to, gl.DYNAMIC_DRAW);
  const bufSeed = attr("aSeed", 4, seeds, gl.STATIC_DRAW);
  const upload = () => {
    gl.bindBuffer(gl.ARRAY_BUFFER, bufFrom);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, from);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufTo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, to);
  };

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.clearColor(0, 0, 0, 0);

  let W = 1;
  let H = 1;
  let aspect = 1;
  let hw = 1;
  let hh = 1;
  let shapes = null;
  let shapeName = "core";
  let stateId = "top";
  let state = { ...DEFAULTS, ...STATES.top };
  let mixStart = -1e9;

  // Animated values (eased toward their targets every frame).
  const v = { scale: 1, dim: 1, fail: 0.3, chaos: 0, tilt: 0.3, ox: 0, oy: 0, pass: 0, flash: 0, ax: 0, ay: 0, px: 0, py: 0, mk: 0, sx: 0, sy: 0, vel: 0 };
  const pointer = { x: 0, y: 0, k: 0 };
  let heroPass = 0;
  let drawStart = -1;
  let bloomStart = reduce ? -100 : -1;
  const shock = new Float32Array([0, 0, -100, 0]);
  const rot = new Float32Array(9);
  let lastScroll = window.scrollY;
  let last = clock();
  let raf = 0;
  let dead = false;

  const resolve = (id) => {
    const base = { ...DEFAULTS, ...STATES[id] };
    return aspect < 0.85 ? { ...base, ...(PORTRAIT[id] || {}) } : base;
  };
  const mixAt = (t) => (reduce ? 1 : clamp01((t - mixStart) / MORPH));

  // CPU copy of the shader's blend, so an interrupted morph continues from where particles are.
  const blendInto = (m, out) => {
    for (let i = 0; i < COUNT; i++) {
      let k = clamp01((m - seeds[i * 4] * 0.45) / 0.55);
      k = k * k * (3 - 2 * k);
      const j = i * 3;
      const x = from[j] + (to[j] - from[j]) * k;
      const y = from[j + 1] + (to[j + 1] - from[j + 1]) * k;
      const z = from[j + 2] + (to[j + 2] - from[j + 2]) * k;
      const qx = x + 0.0001;
      const qy = y + 0.0001;
      const qz = z + 0.0001;
      const len = Math.hypot(qx, qy, qz) || 1;
      const burst = Math.sin(k * Math.PI) * (0.18 + seeds[i * 4 + 1] * 0.35);
      out[j] = x + (qx / len) * burst;
      out[j + 1] = y + (qy / len) * burst;
      out[j + 2] = z + (qz / len) * burst;
    }
  };

  const morphTo = (name) => {
    const t = clock();
    blendInto(mixAt(t), tmp);
    from.set(tmp);
    to.set(shapes[name]);
    shapeName = name;
    mixStart = t;
    upload();
  };

  let sizeKey = "";
  const resize = () => {
    W = window.innerWidth;
    H = window.innerHeight;
    aspect = W / H;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    gl.viewport(0, 0, canvas.width, canvas.height);
    hh = CAM * Math.tan(FOV / 2);
    hw = hh * aspect;
    gl.uniformMatrix4fv(U.uProj, false, perspective(FOV, aspect, 0.1, 100));
    gl.uniform1f(U.uAspect, aspect);
    gl.uniform1f(U.uPx, dpr);
    gl.uniform1f(U.uSize, Math.min(W, H) < 600 ? 3.8 : 4.9);
    state = resolve(stateId);
    // Rebuild geometry only for real layout changes — not when a phone's URL bar slides in and out.
    const key = `${W}x${Math.round(H / 120)}`;
    if (key !== sizeKey) {
      sizeKey = key;
      shapes = buildShapes(hw, hh);
      to.set(shapes[shapeName]);
      from.set(to);
      mixStart = -1e9;
      upload();
    }
    poke();
  };

  const setState = (id) => {
    if (!STATES[id] || id === stateId) return;
    stateId = id;
    state = resolve(id);
    if (state.shape !== shapeName) morphTo(state.shape);
    if (state.pass === "draw") drawStart = clock() + (reduce ? -10 : 0.7);
    poke();
  };

  const passTarget = (t) => {
    if (state.pass === "hero") return heroPass;
    if (state.pass === "draw") return drawStart < 0 ? 0 : easeInOut(clamp01((t - drawStart) / 2.4));
    return state.pass;
  };

  const render = (now) => {
    const t = now;
    const dt = Math.min(0.05, Math.max(0, t - last));
    last = t;
    const ease = (rate) => (reduce ? 1 : 1 - Math.pow(1 - rate, dt * 60));
    const st = state;

    // Position: follow an anchor element (the hero stage) or sit at the configured offset.
    let tx = st.x * hw;
    let ty = st.y * hh;
    const el = st.anchor && suite.anchors[stateId];
    if (el) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 || r.height > 0) {
        tx = ((r.left + r.width / 2) / W) * 2 * hw - hw;
        ty = hh - ((r.top + r.height / 2) / H) * 2 * hh;
      }
    }
    v.ox += (tx - v.ox) * ease(el ? 0.22 : 0.05);
    v.oy += (ty - v.oy) * ease(el ? 0.22 : 0.05);
    v.scale += (st.scale - v.scale) * ease(0.04);
    v.dim += (st.dim - v.dim) * ease(0.04);
    v.fail += (st.fail - v.fail) * ease(0.04);
    v.chaos += (st.chaos - v.chaos) * ease(0.03);
    v.tilt += (st.tilt - v.tilt) * ease(0.04);
    const fast = st.pass === "hero" || st.pass === "draw";
    v.pass += (passTarget(t) - v.pass) * ease(fast ? 0.35 : 0.035);
    v.flash = reduce ? 0 : Math.max(0, v.flash - dt * 1.2);

    const [spinX, spinY] = st.face || reduce ? [0, 0] : st.spin;
    if (spinX) v.ax += spinX * dt;
    else v.ax += (nearestTurn(v.ax) - v.ax) * ease(0.035);
    if (spinY) v.ay += spinY * dt;
    else v.ay += (nearestTurn(v.ay) - v.ay) * ease(0.035);
    v.px += (pointer.x * 0.32 * pointer.k - v.px) * ease(0.04);
    v.py += (-pointer.y * 0.2 * pointer.k - v.py) * ease(0.04);
    v.sx += (pointer.x - v.sx) * ease(0.3);
    v.sy += (pointer.y - v.sy) * ease(0.3);
    v.mk += (pointer.k - v.mk) * ease(0.08);

    // Scroll velocity (Lenis when smooth-scrolling, otherwise the raw scroll delta).
    const y = window.scrollY;
    const vel = smooth.lenis ? smooth.lenis.velocity : (y - lastScroll) / Math.max(dt * 60, 1);
    lastScroll = y;
    v.vel += (Math.max(-1, Math.min(1, vel / 40)) - v.vel) * ease(0.12);

    // Intro: bloom out of a point while the camera dollies in.
    const since = bloomStart < -50 ? 10 : bloomStart < 0 ? 0 : t - bloomStart;
    const bloom = clamp01(since / 2.1);
    const camZ = CAM + 12 * (1 - easeOutCubic(clamp01(since / 2.6)));

    gl.uniformMatrix3fv(U.uRot, false, rotation(rot, v.tilt + v.py, v.ay + v.px, v.ax));
    gl.uniform3f(U.uOffset, v.ox, v.oy, 0);
    gl.uniform1f(U.uCamZ, camZ);
    gl.uniform1f(U.uMix, mixAt(t));
    gl.uniform1f(U.uBloom, bloom);
    gl.uniform1f(U.uScale, v.scale * (1 + (reduce ? 0 : Math.sin(t * 0.9) * 0.01) + v.flash * 0.05));
    gl.uniform1f(U.uTime, reduce ? 0 : t);
    gl.uniform1f(U.uChaos, v.chaos);
    gl.uniform2f(U.uMouse, v.sx, v.sy);
    gl.uniform1f(U.uMouseK, reduce ? 0 : v.mk);
    gl.uniform4fv(U.uShock, shock);
    gl.uniform1f(U.uVel, reduce ? 0 : v.vel);
    gl.uniform1f(U.uPass, v.pass);
    gl.uniform1f(U.uFail, v.fail);
    gl.uniform1f(U.uDim, v.dim);
    gl.uniform1f(U.uFlash, v.flash);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.POINTS, 0, COUNT);
  };

  const loop = () => {
    raf = requestAnimationFrame(loop);
    if (!document.hidden) render(clock());
  };
  // Reduced motion: no loop — draw a single still frame whenever something changes.
  let pending = 0;
  function poke() {
    if (!reduce || dead || pending) return;
    pending = requestAnimationFrame(() => {
      pending = 0;
      render(clock());
    });
  }

  // Pointer (mouse hover, or a finger while it's down) and click shockwaves.
  const toNdc = (e) => [(e.clientX / W) * 2 - 1, 1 - (e.clientY / H) * 2];
  const interactive = (e) => e.target instanceof Element && e.target.closest("a, button, input, textarea, select, [role='button'], [data-no-shock]");
  const onMove = (e) => {
    if (e.pointerType === "touch" && e.buttons === 0) return;
    [pointer.x, pointer.y] = toNdc(e);
    pointer.k = 1;
  };
  const onDown = (e) => {
    const [x, y] = toNdc(e);
    if (e.pointerType === "touch") {
      pointer.x = x;
      pointer.y = y;
      pointer.k = 1;
    }
    if (!interactive(e)) shock.set([x, y, clock(), 1]);
  };
  const onUp = (e) => {
    if (e.pointerType === "touch") pointer.k = 0;
  };
  const onLeave = () => {
    pointer.k = 0;
  };
  // Context lost (GPU reset, too many contexts…): stop, and let the CSS fallbacks take over.
  const onLost = (e) => {
    e.preventDefault();
    cancelAnimationFrame(raf);
    dead = true;
    document.documentElement.dataset.suite = "off";
  };
  // Reduced motion draws still frames only — but anchored shapes must still follow the page.
  const onScroll = () => poke();

  resize();
  window.addEventListener("resize", resize);
  canvas.addEventListener("webglcontextlost", onLost);
  if (reduce) {
    window.addEventListener("scroll", onScroll, { passive: true });
  } else {
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("pointerup", onUp, { passive: true });
    window.addEventListener("pointercancel", onUp, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    raf = requestAnimationFrame(loop);
  }

  return {
    setState,
    setHeroPass(p) {
      heroPass = p;
      poke();
    },
    flash() {
      v.flash = 1;
      poke();
    },
    bloom() {
      if (bloomStart === -1) bloomStart = clock();
      poke();
    },
    destroy() {
      dead = true;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(pending);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", onScroll);
      canvas.removeEventListener("webglcontextlost", onLost);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      // Free GPU objects but keep the context: React StrictMode re-runs effects on the same canvas.
      gl.deleteBuffer(bufFrom);
      gl.deleteBuffer(bufTo);
      gl.deleteBuffer(bufSeed);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    },
  };
}

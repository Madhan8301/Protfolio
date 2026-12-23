/*
  Shape library for the Suite: every shape is exactly COUNT points, already sorted into "wave order",
  so particle i of one shape flies to particle i of the next, and a pass-wave that sweeps through
  particle order reads naturally for each shape (top-to-bottom on the sphere, left-to-right along
  the pipeline, along the stroke of the ✓ …).

  Sizes are derived from the visible half-width / half-height of the z = 0 plane (hw, hh, in world
  units), so shapes fit any viewport. Deterministic (seeded) so the field looks the same every visit.
*/

export const COUNT = 6000;

function mulberry32(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gaussian(rand) {
  let u = 0;
  let v = 0;
  while (u === 0) u = rand();
  while (v === 0) v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function pack(points) {
  const out = new Float32Array(COUNT * 3);
  for (let i = 0; i < COUNT; i++) {
    out[i * 3] = points[i][0];
    out[i * 3 + 1] = points[i][1];
    out[i * 3 + 2] = points[i][2];
  }
  return out;
}

/* The suite: a Fibonacci sphere (top → bottom) wrapped in two orbit rings. */
function core(rand, hw, hh) {
  const R = Math.min(hh * 0.6, hw * 0.78);
  const pts = [];
  const M = Math.floor(COUNT * 0.86);
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < M; i++) {
    const y = 1 - (2 * (i + 0.5)) / M;
    const r = Math.sqrt(1 - y * y);
    const k = R * (1 + (rand() - 0.5) * 0.035);
    pts.push([Math.cos(i * golden) * r * k, y * k, Math.sin(i * golden) * r * k]);
  }
  for (let i = M; i < COUNT; i++) {
    const ring = (i - M) % 2;
    const a = rand() * Math.PI * 2;
    const rr = R * (ring ? 1.36 : 1.58) * (1 + (rand() - 0.5) * 0.02);
    const x = Math.cos(a) * rr;
    const y0 = (rand() - 0.5) * R * 0.012;
    const z = Math.sin(a) * rr;
    const tx = ring ? 1.2 : 1.42;
    const tz = ring ? 0.45 : -0.36;
    const y1 = y0 * Math.cos(tx) - z * Math.sin(tx);
    const z1 = y0 * Math.sin(tx) + z * Math.cos(tx);
    pts.push([x * Math.cos(tz) - y1 * Math.sin(tz), x * Math.sin(tz) + y1 * Math.cos(tz), z1]);
  }
  return pack(pts);
}

/* Manual testing: a loose, drifting cloud across the whole screen (wave runs outward from centre). */
function chaos(rand, hw, hh) {
  const pts = [];
  for (let i = 0; i < COUNT; i++) {
    pts.push([gaussian(rand) * hw * 0.52, gaussian(rand) * hh * 0.58, gaussian(rand) * 1.1 - 0.5]);
  }
  pts.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
  return pack(pts);
}

/* The pipeline: a double helix along X (wave runs left → right, like stages of a build). */
function helix(rand, hw, hh) {
  const L = hw * 2.5;
  const R = Math.min(0.62, hh * 0.3);
  const turns = 4.2;
  const pts = [];
  const strandN = Math.floor(COUNT * 0.8);
  for (let i = 0; i < strandN; i++) {
    const t = rand();
    const ang = t * turns * Math.PI * 2 + (i % 2) * Math.PI;
    pts.push([(t - 0.5) * L, Math.cos(ang) * R + gaussian(rand) * 0.03, Math.sin(ang) * R + gaussian(rand) * 0.03]);
  }
  const rungs = 44;
  for (let i = strandN; i < COUNT; i++) {
    const t = (((i - strandN) % rungs) + 0.5) / rungs;
    const ang = t * turns * Math.PI * 2;
    const u = rand() * 2 - 1;
    pts.push([(t - 0.5) * L, Math.cos(ang) * R * u, Math.sin(ang) * R * u]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  return pack(pts);
}

/* Architecture: an 18³ crystal lattice inside a faint shell (wave descends layer by layer). */
function lattice(rand, hw, hh) {
  const n = 18;
  const side = Math.min(hh * 1.02, hw * 1.1);
  const st = side / (n - 1);
  const pts = [];
  for (let x = 0; x < n; x++)
    for (let y = 0; y < n; y++)
      for (let z = 0; z < n; z++) pts.push([(x - (n - 1) / 2) * st, (y - (n - 1) / 2) * st, (z - (n - 1) / 2) * st]);
  while (pts.length < COUNT) {
    const u = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    const R = side * 0.98;
    pts.push([Math.cos(a) * r * R, u * R, Math.sin(a) * r * R]);
  }
  pts.sort((a, b) => b[1] - a[1]);
  return pack(pts);
}

/* Body of work: a three-arm spiral galaxy in the XZ plane (wave expands from the core). */
function galaxy(rand, hw, hh) {
  const Rmax = Math.min(hw * 0.9, hh * 1.5);
  const arms = 3;
  const pts = [];
  for (let i = 0; i < COUNT; i++) {
    const r = Math.pow(rand(), 0.55) * Rmax;
    const f = r / Rmax;
    const spread = gaussian(rand) * (0.1 + 0.28 * (1 - f));
    const ang = (i % arms) * ((Math.PI * 2) / arms) + f * 3.4 + spread;
    pts.push([Math.cos(ang) * r, gaussian(rand) * 0.05 * (1.2 - f), Math.sin(ang) * r]);
  }
  pts.sort((a, b) => Math.hypot(a[0], a[2]) - Math.hypot(b[0], b[2]));
  return pack(pts);
}

/* The sign-off: a ✓, ordered along its stroke so the pass-wave draws it. */
function check(rand, hw, hh) {
  const k = Math.min(hh * 0.62, hw * 0.55);
  const A = [-0.95, 0.04];
  const B = [-0.3, -0.62];
  const C = [1.05, 0.9];
  const cx = 0.05;
  const cy = 0.14;
  const l1 = Math.hypot(B[0] - A[0], B[1] - A[1]);
  const l2 = Math.hypot(C[0] - B[0], C[1] - B[1]);
  const pts = [];
  for (let i = 0; i < COUNT; i++) {
    const s = rand() * (l1 + l2);
    const [P, Q, len, t] = s < l1 ? [A, B, l1, s / l1] : [B, C, l2, (s - l1) / l2];
    const x = P[0] + (Q[0] - P[0]) * t;
    const y = P[1] + (Q[1] - P[1]) * t;
    const nx = -(Q[1] - P[1]) / len;
    const ny = (Q[0] - P[0]) / len;
    const w = gaussian(rand) * 0.065;
    pts.push([(x - cx + nx * w) * k, (y - cy + ny * w) * k, gaussian(rand) * 0.06 * k, s]);
  }
  pts.sort((a, b) => a[3] - b[3]);
  return pack(pts);
}

export function buildShapes(hw, hh) {
  const rand = mulberry32(8301);
  return {
    core: core(rand, hw, hh),
    chaos: chaos(rand, hw, hh),
    helix: helix(rand, hw, hh),
    lattice: lattice(rand, hw, hh),
    galaxy: galaxy(rand, hw, hh),
    check: check(rand, hw, hh),
  };
}

// Per-particle constants: x = morph stagger, y = size/brightness, z = hue, w = wave order (0 → 1).
export function buildSeeds() {
  const rand = mulberry32(2025);
  const out = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    out[i * 4] = rand();
    out[i * 4 + 1] = Math.pow(rand(), 1.6);
    out[i * 4 + 2] = rand();
    out[i * 4 + 3] = i / (COUNT - 1);
  }
  return out;
}

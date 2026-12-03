// Procedural hand geometry, no three.js needed (plain arrays).
//
// One adult LEFT hand, palm down, fingers pointing +X, back of the hand +Y,
// thumb towards +Z. Units are centimetres, from real proportions: palm
// ~10 cm, middle finger ~9.4 cm, knuckle span ~8 cm. The robotic hand is the
// same skeleton mirrored in X (a right hand pointing -X).
//
// The human hand is a smooth implicit surface (signed distance field) built
// from tapered capsules. It is drawn as cross-section contour lines, like
// slices of a scan, plus points scattered on the surface.

const DEG = Math.PI / 180;

// ---- Small vector helpers (arrays [x, y, z]) ---------------------------------
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// Rotate v about unit axis k by angle (Rodrigues).
function rotate(v, k, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const kv = cross(k, v);
  const kd = dot(k, v) * (1 - c);
  return [v[0] * c + kv[0] * s + k[0] * kd, v[1] * c + kv[1] * s + k[1] * kd, v[2] * c + kv[2] * s + k[2] * kd];
}

// ---- Skeleton ----------------------------------------------------------------
// Fingers: metacarpal base, knuckle (MCP), phalanx lengths, radii at each
// joint and the tip, spread (deg, + towards the thumb) and flexion per joint.
const FINGERS = [
  { name: 'index', base: [1.2, 0.1, 1.55], mcp: [9.4, 0.05, 2.5], len: [4.1, 2.45, 1.95], r: [0.96, 0.86, 0.74, 0.6], spread: 3 },
  { name: 'middle', base: [1.3, 0.2, 0.5], mcp: [9.75, 0.15, 0.72], len: [4.5, 2.85, 2.05], r: [1.0, 0.9, 0.77, 0.62], spread: 0 },
  { name: 'ring', base: [1.2, 0.1, -0.55], mcp: [9.25, 0.05, -1.02], len: [4.2, 2.75, 2.0], r: [0.94, 0.85, 0.72, 0.58], spread: -5 },
  { name: 'little', base: [1.1, -0.1, -1.55], mcp: [8.25, -0.2, -2.62], len: [3.4, 2.05, 1.8], r: [0.84, 0.76, 0.64, 0.52], spread: -11 },
];
const THUMB = {
  cmc: [1.6, -0.55, 2.05],
  len: [4.1, 3.0, 2.4],
  r: [1.12, 1.0, 0.9, 0.72],
  dirs: [[0.7, -0.3, 0.64], [0.86, -0.24, 0.45], [0.95, -0.17, 0.25]],
};

// Poses: flexion in degrees per finger [MCP, PIP, DIP]. The reaching index
// is almost straight; the others fall into a relaxed cascade.
export const POSES = {
  human: { index: [5, 9, 6], middle: [26, 40, 20], ring: [36, 50, 24], little: [44, 56, 26], thumbCurl: 0 },
  robot: { index: [3, 6, 4], middle: [22, 34, 18], ring: [32, 44, 22], little: [40, 50, 24], thumbCurl: 4 },
};

/** Joint positions for a pose: { fingers: [{ joints: [mcp, pip, dip, tip], r }], thumb: {...}, tip } */
export function skeleton(pose) {
  const up = [0, 1, 0];
  const fingers = FINGERS.map((f) => {
    let d = norm(sub(f.mcp, f.base));
    d = rotate(d, up, f.spread * DEG);
    const flex = pose[f.name];
    const joints = [f.mcp];
    let p = f.mcp;
    for (let i = 0; i < 3; i++) {
      const axis = norm(cross(up, d));
      d = rotate(d, axis, flex[i] * DEG);
      p = add(p, scale(d, f.len[i]));
      joints.push(p);
    }
    return { name: f.name, base: f.base, joints, r: f.r };
  });
  const tj = [THUMB.cmc];
  let p = THUMB.cmc;
  THUMB.dirs.forEach((d0, i) => {
    let d = norm(d0);
    // Curl the thumb a little towards the palm (about the palm's long axis).
    if (pose.thumbCurl) d = rotate(d, [1, 0, 0], -pose.thumbCurl * DEG * (i + 1) / 3);
    p = add(p, scale(d, THUMB.len[i]));
    tj.push(p);
  });
  return { fingers, thumb: { joints: tj, r: THUMB.r }, tip: fingers[0].joints[3] };
}

// ---- Signed distance field ---------------------------------------------------
// Round cone (tapered capsule) from a (radius r1) to b (radius r2); iq's formula.
function roundCone(px, py, pz, c) {
  const pax = px - c.ax; const pay = py - c.ay; const paz = pz - c.az;
  const y = pax * c.bax + pay * c.bay + paz * c.baz;
  const z = y - c.l2;
  const xx = pax * c.l2 - c.bax * y;
  const xy = pay * c.l2 - c.bay * y;
  const xz = paz * c.l2 - c.baz * y;
  const x2 = xx * xx + xy * xy + xz * xz;
  const y2 = y * y * c.l2;
  const z2 = z * z * c.l2;
  const k = Math.sign(c.rr) * c.rr * c.rr * x2;
  if (Math.sign(z) * c.a2 * z2 > k) return Math.sqrt(x2 + z2) * c.il2 - c.r2;
  if (Math.sign(y) * c.a2 * y2 < k) return Math.sqrt(x2 + y2) * c.il2 - c.r1;
  return (Math.sqrt(x2 * c.a2 * c.il2) + y * c.rr) * c.il2 - c.r1;
}
function makeCone(a, b, r1, r2, zScale = 1) {
  const bax = b[0] - a[0]; const bay = b[1] - a[1]; const baz = (b[2] - a[2]) / zScale;
  const l2 = bax * bax + bay * bay + baz * baz;
  const rr = r1 - r2;
  const centre = scale(add(a, b), 0.5);
  return {
    kind: 0, ax: a[0], ay: a[1], az: a[2] / zScale, bax, bay, baz, l2, il2: 1 / l2, rr, a2: l2 - rr * rr, r1, r2, zScale,
    cx: centre[0], cy: centre[1], cz: centre[2], bound: Math.sqrt(l2) * 0.5 * Math.max(1, zScale) + Math.max(r1, r2) * Math.max(1, zScale),
    minX: Math.min(a[0], b[0]) - Math.max(r1, r2) * 1.05, maxX: Math.max(a[0], b[0]) + Math.max(r1, r2) * 1.05,
    minY: Math.min(a[1], b[1]) - Math.max(r1, r2) * 1.05, maxY: Math.max(a[1], b[1]) + Math.max(r1, r2) * 1.05,
    minZ: Math.min(a[2], b[2]) - Math.max(r1, r2) * zScale * 1.05, maxZ: Math.max(a[2], b[2]) + Math.max(r1, r2) * zScale * 1.05,
  };
}
function makeEllipsoid(c, r) {
  return {
    kind: 1, cx: c[0], cy: c[1], cz: c[2], rx: r[0], ry: r[1], rz: r[2], bound: Math.max(r[0], r[1], r[2]),
    minX: c[0] - r[0], maxX: c[0] + r[0], minY: c[1] - r[1], maxY: c[1] + r[1], minZ: c[2] - r[2], maxZ: c[2] + r[2],
  };
}
function primDist(px, py, pz, c) {
  if (c.kind === 1) {
    const x = (px - c.cx) / c.rx; const y = (py - c.cy) / c.ry; const z = (pz - c.cz) / c.rz;
    const k0 = Math.sqrt(x * x + y * y + z * z);
    const x1 = x / c.rx; const y1 = y / c.ry; const z1 = z / c.rz;
    const k1 = Math.sqrt(x1 * x1 + y1 * y1 + z1 * z1) || 1e-6;
    return k0 * (k0 - 1) / k1;
  }
  return roundCone(px, py, pz / c.zScale, c);
}
function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** The human hand as groups of primitives, blended per group. */
export function humanField(pose = POSES.human) {
  const sk = skeleton(pose);
  const palm = [
    makeCone([-12, -0.15, 0.2], [0.4, -0.02, 0.3], 1.78, 1.62, 1.42),       // forearm, wider than deep
    makeEllipsoid([5.0, -0.18, 0.05], [4.75, 1.18, 3.72]),                   // palm body
    makeCone([1.8, -0.95, 1.85], sk.thumb.joints[1], 1.42, 1.02),            // thenar (ball of the thumb)
    makeCone([2.0, -0.6, -1.65], [7.4, -0.48, -2.35], 1.12, 0.92),           // hypothenar
  ];
  for (const f of sk.fingers) palm.push(makeCone(f.base, f.joints[0], 0.72, f.r[0] * 0.98));  // metacarpals: knuckle ridges
  const fingers = sk.fingers.map((f) => [0, 1, 2].map((i) => makeCone(f.joints[i], f.joints[i + 1], f.r[i], f.r[i + 1])));
  const thumb = [1, 2].map((i) => makeCone(sk.thumb.joints[i], sk.thumb.joints[i + 1], sk.thumb.r[i], sk.thumb.r[i + 1]));
  const groups = [{ prims: palm, k: 1.25, join: 0 }, ...fingers.map((prims) => ({ prims, k: 0, join: 0.55 })), { prims: thumb, k: 0, join: 0.6 }];
  const all = groups.flatMap((g) => g.prims);
  const bounds = {
    minX: Math.min(...all.map((p) => p.minX)), maxX: Math.max(...all.map((p) => p.maxX)),
    minY: Math.min(...all.map((p) => p.minY)), maxY: Math.max(...all.map((p) => p.maxY)),
    minZ: Math.min(...all.map((p) => p.minZ)), maxZ: Math.max(...all.map((p) => p.maxZ)),
  };

  // Distance; prims whose bounds are far from p are skipped (they can't win).
  function sdf(px, py, pz) {
    let d = 1e9;
    for (const g of groups) {
      let gd = 1e9;
      for (const c of g.prims) {
        const lower = Math.hypot(px - c.cx, py - c.cy, pz - c.cz) - c.bound;
        if (lower > Math.min(gd, d) + 1.3) continue;
        const pd = primDist(px, py, pz, c);
        gd = g.k ? smin(gd, pd, g.k) : Math.min(gd, pd);
      }
      d = g.join && d < 1e8 ? smin(d, gd, g.join) : Math.min(d, gd);
    }
    return d;
  }
  return { sdf, bounds, skeleton: sk, prims: all };
}

// ---- Marching squares ---------------------------------------------------------
// Contours of f = 0 on a grid. Calls emit(u0, v0, u1, v1, gu, gv) per segment
// in grid units (with the field's gradient for shading).
function marchingSquares(f, nu, nv, emit) {
  const at = (i, j) => f[j * nu + i];
  for (let j = 0; j < nv - 1; j++) {
    for (let i = 0; i < nu - 1; i++) {
      const a = at(i, j); const b = at(i + 1, j); const c = at(i + 1, j + 1); const d = at(i, j + 1);
      let code = 0;
      if (a < 0) code |= 1;
      if (b < 0) code |= 2;
      if (c < 0) code |= 4;
      if (d < 0) code |= 8;
      if (code === 0 || code === 15) continue;
      // Edge crossing points: bottom (a-b), right (b-c), top (d-c), left (a-d).
      const e = [
        () => [i + a / (a - b), j],
        () => [i + 1, j + b / (b - c)],
        () => [i + d / (d - c), j + 1],
        () => [i, j + a / (a - d)],
      ];
      const gu = (b + c - a - d) * 0.5;
      const gv = (d + c - a - b) * 0.5;
      const seg = (p, q) => { const P = e[p](); const Q = e[q](); emit(P[0], P[1], Q[0], Q[1], gu, gv); };
      switch (code) {
        case 1: case 14: seg(3, 0); break;
        case 2: case 13: seg(0, 1); break;
        case 3: case 12: seg(3, 1); break;
        case 4: case 11: seg(1, 2); break;
        case 6: case 9: seg(0, 2); break;
        case 7: case 8: seg(3, 2); break;
        case 5: case 10: {
          const centre = (a + b + c + d) / 4;
          if ((centre < 0) === (code === 5)) { seg(3, 2); seg(0, 1); } else { seg(3, 0); seg(1, 2); }
          break;
        }
        default: break;
      }
    }
  }
}

/**
 * Contour lines of the human hand.
 * Returns Float32Arrays: positions (xyz per vertex, 2 vertices per segment),
 * normals (approximate, for shading) and along (0 at the forearm .. 1 at the
 * fingertip, for the scan-in reveal).
 */
export function humanContours(field, { step = 0.3, cell = 0.11, lengthStep = 0.62 } = {}) {
  const { sdf, bounds, prims } = field;
  const pos = [];
  const nrm = [];
  const minX = -9;
  const span = bounds.maxX - minX;
  const pushSeg = (p0, p1, n) => {
    pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]);
    nrm.push(n[0], n[1], n[2], n[0], n[1], n[2]);
  };

  // Rings: slices across the hand (planes x = const).
  for (let x = minX + step * 0.5; x < bounds.maxX; x += step) {
    const near = prims.filter((c) => x >= c.minX - 0.6 && x <= c.maxX + 0.6);
    if (!near.length) continue;
    const y0 = Math.min(...near.map((c) => c.minY)) - 0.4; const y1 = Math.max(...near.map((c) => c.maxY)) + 0.4;
    const z0 = Math.min(...near.map((c) => c.minZ)) - 0.4; const z1 = Math.max(...near.map((c) => c.maxZ)) + 0.4;
    const nu = Math.ceil((z1 - z0) / cell) + 1; const nv = Math.ceil((y1 - y0) / cell) + 1;
    const f = new Float32Array(nu * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) f[j * nu + i] = sdf(x, y0 + j * cell, z0 + i * cell);
    marchingSquares(f, nu, nv, (u0, v0, u1, v1, gu, gv) => {
      const n = norm([0, gv, gu]);
      pushSeg([x, y0 + v0 * cell, z0 + u0 * cell], [x, y0 + v1 * cell, z0 + u1 * cell], n);
    });
  }
  const ringCount = pos.length / 6;

  // Long lines: slices along the hand (planes z = const), fewer of them.
  {
    const x0 = minX; const x1 = bounds.maxX + 0.3;
    const y0 = bounds.minY - 0.3; const y1 = bounds.maxY + 0.3;
    const nu = Math.ceil((x1 - x0) / cell) + 1; const nv = Math.ceil((y1 - y0) / cell) + 1;
    const f = new Float32Array(nu * nv);
    for (let z = bounds.minZ + lengthStep * 0.5; z < bounds.maxZ; z += lengthStep) {
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) f[j * nu + i] = sdf(x0 + i * cell, y0 + j * cell, z);
      marchingSquares(f, nu, nv, (u0, v0, u1, v1, gu, gv) => {
        const n = norm([gu, gv, 0]);
        pushSeg([x0 + u0 * cell, y0 + v0 * cell, z], [x0 + u1 * cell, y0 + v1 * cell, z], n);
      });
    }
  }

  const positions = new Float32Array(pos);
  const normals = new Float32Array(nrm);
  const along = new Float32Array(positions.length / 3);
  for (let i = 0; i < along.length; i++) along[i] = (positions[i * 3] - minX) / span;
  return { positions, normals, along, ringCount };
}

/** Points on the human hand's surface (projected onto the field). */
export function humanSurfacePoints(field, count, rand) {
  const { sdf, bounds } = field;
  const out = new Float32Array(count * 3);
  const e = 0.02;
  let n = 0;
  let guard = count * 40;
  while (n < count && guard-- > 0) {
    let x = bounds.minX + rand() * (bounds.maxX - bounds.minX);
    if (x < -8) continue; // the forearm fades out; keep the points on the hand
    let y = bounds.minY + rand() * (bounds.maxY - bounds.minY);
    let z = bounds.minZ + rand() * (bounds.maxZ - bounds.minZ);
    let d = sdf(x, y, z);
    if (d > 1.2) continue;
    for (let it = 0; it < 4; it++) {
      const gx = sdf(x + e, y, z) - sdf(x - e, y, z);
      const gy = sdf(x, y + e, z) - sdf(x, y - e, z);
      const gz = sdf(x, y, z + e) - sdf(x, y, z - e);
      const gl = Math.hypot(gx, gy, gz) || 1;
      x -= gx / gl * d; y -= gy / gl * d; z -= gz / gl * d;
      d = sdf(x, y, z);
    }
    if (Math.abs(d) > 0.03) continue;
    out[n * 3] = x; out[n * 3 + 1] = y; out[n * 3 + 2] = z;
    n++;
  }
  return out.subarray(0, n * 3);
}
